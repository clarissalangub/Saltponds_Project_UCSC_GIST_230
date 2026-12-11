# 05_classify.R ----------------------------------------------------------------
# Steps 9–10: train a random forest on digitized points, assess accuracy, and
# classify every exported Landsat scene / composite into 4 classes:
#   0 = open water, 1 = mudflat, 2 = vegetated marsh, 3 = levee/upland
#
# INPUTS (relative to the project folder = working directory)
#   data/scenes/scene_*.tif, data/scenes/composite_*.tif   (from 03_export_scenes.js)
#   data/vector/training_points*.shp  fields: class (0-3), year (e.g. 2016)
#     One file (ArcGIS Pro) or one per year (training_points_<YEAR>.shp from
#     04b_training_points.js) - every matching file is read and combined.
# OUTPUTS
#   output/training_samples.csv        band values at every point
#   output/accuracy_confusion.csv      confusion matrix (validation set)
#   output/accuracy_by_class.csv       producer's / user's accuracy per class
#   output/rf_model.rds                saved model
#   output/classified/class_<name>.tif one classified map per scene
# ------------------------------------------------------------------------------

# install.packages(c("terra", "sf", "randomForest"))   # first time only
library(terra)
library(sf)
library(randomForest)

# ---- Settings -----------------------------------------------------------------
SCENE_DIR    <- "data/scenes"
POINTS_DIR   <- "data/vector"
OUT_DIR      <- "output"
BANDS        <- c("blue", "green", "red", "nir", "swir1", "swir2", "NDVI", "MNDWI")
CLASS_NAMES  <- c("0" = "water", "1" = "mudflat", "2" = "marsh", "3" = "upland")
TRAIN_FRAC   <- 0.7      # 70% train / 30% validation, split within each class
NTREE        <- 500
set.seed(42)             # makes the split and the forest reproducible

dir.create(file.path(OUT_DIR, "classified"), recursive = TRUE, showWarnings = FALSE)

# ---- Helper: read one exported GeoTIFF ------------------------------------------
read_scene <- function(f) {
  r <- rast(f)
  names(r) <- BANDS          # GEE band names may not survive export; set them
  NAflag(r) <- -9999         # export NoData value
  r
}

# Year from a file name: scene_LT05_044034_20060616.tif or composite_2003.tif
file_year <- function(f) {
  b <- basename(f)
  if (grepl("^composite_", b)) return(as.integer(sub("composite_(\\d{4}).*", "\\1", b)))
  as.integer(substr(sub(".*_(\\d{8})\\.tif$", "\\1", b), 1, 4))
}

scene_files <- list.files(SCENE_DIR, pattern = "^(scene|composite)_.*\\.tif$", full.names = TRUE)
scene_years <- sapply(scene_files, file_year)
cat(length(scene_files), "rasters found, years", min(scene_years), "to", max(scene_years), "\n")

# ---- 1. Read training points ---------------------------------------------------
pt_files <- list.files(POINTS_DIR, pattern = "^training_points.*\\.shp$", full.names = TRUE)
if (length(pt_files) == 0) stop("No training_points*.shp in ", POINTS_DIR)
target_crs <- crs(rast(scene_files[1]))
pts <- do.call(rbind, lapply(pt_files, function(f) {
  p <- st_read(f, quiet = TRUE)
  stopifnot(all(c("class", "year") %in% names(p)))
  st_transform(p[, c("class", "year")], target_crs)
}))
pts$class <- as.integer(pts$class)
pts$year  <- as.integer(pts$year)
cat("Read", nrow(pts), "points from", length(pt_files), "file(s)\n")
pts$pt_id <- seq_len(nrow(pts))
cat("\nPoints per class:\n"); print(table(CLASS_NAMES[as.character(pts$class)]))
cat("\nPoints per year:\n");  print(table(pts$year))

# ---- 2. Extract band values at each point from the scene(s) of the same year ----
samples <- list()
for (yr in sort(unique(pts$year))) {
  files_yr <- scene_files[scene_years == yr]
  if (length(files_yr) == 0) {
    warning("No scene for year ", yr, " - points from that year are skipped")
    next
  }
  p_yr <- vect(pts[pts$year == yr, ])
  for (f in files_yr) {
    vals <- extract(read_scene(f), p_yr, ID = FALSE)
    vals$pt_id <- p_yr$pt_id
    vals$class <- p_yr$class
    vals$year  <- yr
    vals$scene <- basename(f)
    samples[[length(samples) + 1]] <- vals
  }
}
samples <- do.call(rbind, samples)
samples <- samples[complete.cases(samples[, BANDS]), ]   # drop cloud-masked pixels
samples$class <- factor(samples$class, levels = names(CLASS_NAMES))
write.csv(samples, file.path(OUT_DIR, "training_samples.csv"), row.names = FALSE)
cat("\nUsable samples:", nrow(samples), "\n")

# ---- 3. Split train / validation BY POINT, within each class -------------------
# (A point seen in two scenes of one year must not land in both sets.)
pt_class <- unique(samples[, c("pt_id", "class")])
train_ids <- unlist(lapply(split(pt_class$pt_id, pt_class$class), function(ids) {
  ids[sample.int(length(ids), round(length(ids) * TRAIN_FRAC))]
}))
train <- samples[samples$pt_id %in% train_ids, ]
valid <- samples[!samples$pt_id %in% train_ids, ]
cat("Training samples:", nrow(train), " Validation samples:", nrow(valid), "\n")

# ---- 4. Train the random forest -----------------------------------------------
rf <- randomForest(x = train[, BANDS], y = train$class, ntree = NTREE, importance = TRUE)
print(rf)                         # includes out-of-bag (OOB) error
varImpPlot(rf, main = "Band importance")
saveRDS(rf, file.path(OUT_DIR, "rf_model.rds"))

# ---- 5. Accuracy assessment on the held-out validation set ----------------------
pred <- predict(rf, valid[, BANDS])
cm <- table(Predicted = pred, Reference = valid$class)   # rows = map, cols = truth
dimnames(cm) <- lapply(dimnames(cm), function(x) CLASS_NAMES[x])
cat("\nConfusion matrix (validation):\n"); print(cm)

overall   <- sum(diag(cm)) / sum(cm)
producers <- diag(cm) / colSums(cm)   # of true X, share mapped as X (omission)
users     <- diag(cm) / rowSums(cm)   # of mapped X, share that is truly X (commission)
pe    <- sum(rowSums(cm) * colSums(cm)) / sum(cm)^2
kappa <- (overall - pe) / (1 - pe)

acc <- data.frame(class = names(producers),
                  producers_accuracy = round(producers, 3),
                  users_accuracy = round(users, 3))
cat("\nOverall accuracy:", round(overall, 3), "  Kappa:", round(kappa, 3), "\n")
print(acc, row.names = FALSE)
write.csv(as.data.frame.matrix(cm), file.path(OUT_DIR, "accuracy_confusion.csv"))
write.csv(rbind(acc, data.frame(class = "OVERALL", producers_accuracy = round(overall, 3),
                                users_accuracy = round(kappa, 3))),
          file.path(OUT_DIR, "accuracy_by_class.csv"), row.names = FALSE)
# (In the OVERALL row, the users_accuracy column holds kappa.)

# ---- 6. Classify every scene and composite --------------------------------------
# Returns the class code (0-3) instead of a factor index.
pred_fun <- function(model, data, ...) {
  as.integer(as.character(predict(model, data, ...)))
}
for (f in scene_files) {
  out <- file.path(OUT_DIR, "classified", paste0("class_", basename(f)))
  if (file.exists(out)) next                       # skip ones already done
  cls <- predict(read_scene(f), rf, fun = pred_fun, na.rm = TRUE)
  writeRaster(cls, out, datatype = "INT1U", NAflag = 255, overwrite = TRUE)
  cat("classified", basename(f), "\n")
}

# Quick look at the newest map
last <- rast(tail(list.files(file.path(OUT_DIR, "classified"), full.names = TRUE), 1))
plot(last, col = c("#2166ac", "#bf9b6f", "#1a9850", "#bdbdbd"),
     type = "classes", levels = CLASS_NAMES, main = basename(sources(last)))
