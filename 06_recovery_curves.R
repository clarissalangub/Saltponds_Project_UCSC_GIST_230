# 06_recovery_curves.R ---------------------------------------------------------
# Steps 11–13: marsh % per pond per year, logistic recovery curves, and the
# elevation test for Hypothesis 2.
#
# INPUTS
#   output/classified/class_*.tif          (from 05_classify.R)
#   data/vector/ponds.shp                  fields: pond_id, breach_yr
#   data/reference/dem_3dep_5m.tif         (from 04_reference_data.js)
# OUTPUTS
#   output/marsh_by_scene.csv              one row per pond x scene
#   output/marsh_by_year.csv               one row per pond x year
#   output/recovery_parameters.csv         K, r, t0, lag per pond
#   output/fig_recovery_curves.png
#   output/fig_elevation_vs_lag.png
# ------------------------------------------------------------------------------

# install.packages(c("terra", "sf", "ggplot2"))   # first time only
library(terra)
library(sf)
library(ggplot2)

CLASS_DIR   <- "output/classified"
PONDS_SHP   <- "data/vector/ponds.shp"
DEM_TIF     <- "data/reference/dem_3dep_5m.tif"
OUT_DIR     <- "output"
MARSH_CLASS <- 2
MIN_VALID   <- 0.7   # skip pond-scene pairs with < 70% of pixels unmasked

# Scenes to leave out entirely (file names in output/classified), with reasons:
#   2003 composite  - misclassifies pre-breach salt ponds as marsh
#   2012 Landsat 7  - SLC-off striping leaves partial, uneven pond coverage
#   2013, 2015 composites - summer medians mix tide stages (no low-tide scene)
EXCLUDE_SCENES <- c("class_composite_2003.tif",
                    "class_composite_2013.tif",
                    "class_composite_2015.tif",
                    "class_scene_LE07_044034_20120608.tif",
                    "class_scene_LE07_044034_20120624.tif")

# Fit curves from this many years since breach onward. 0 = post-breach only.
# Pre-breach years are still saved and plotted, just not used in the fit,
# because the classifier is unreliable on active salt ponds.
FIT_FROM_T <- 0

# ---- 1. Ponds ------------------------------------------------------------------
class_files <- list.files(CLASS_DIR, pattern = "^class_.*\\.tif$", full.names = TRUE)
n_excl <- sum(basename(class_files) %in% EXCLUDE_SCENES)
class_files <- class_files[!basename(class_files) %in% EXCLUDE_SCENES]
cat(length(class_files), "classified rasters used;", n_excl, "excluded\n")
ponds <- st_read(PONDS_SHP, quiet = TRUE)
stopifnot(all(c("pond_id", "breach_yr") %in% names(ponds)))
ponds <- st_transform(ponds, crs(rast(class_files[1])))
pv <- vect(ponds)

file_year <- function(f) {
  b <- basename(f)
  if (grepl("composite_", b)) return(as.integer(sub(".*composite_(\\d{4}).*", "\\1", b)))
  as.integer(substr(sub(".*_(\\d{8})\\.tif$", "\\1", b), 1, 4))
}

# ---- 2. Marsh % per pond per scene ---------------------------------------------
rows <- list()
for (f in class_files) {
  cls <- rast(f)
  ex  <- extract(cls, pv)                    # one row per pixel: ID, value
  names(ex) <- c("ID", "value")
  n_total <- tapply(ex$value, ex$ID, length)
  n_valid <- tapply(!is.na(ex$value), ex$ID, sum)
  n_marsh <- tapply(ex$value == MARSH_CLASS, ex$ID, sum, na.rm = TRUE)
  rows[[f]] <- data.frame(
    pond_id   = ponds$pond_id[as.integer(names(n_total))],
    scene     = basename(f),
    composite = grepl("composite_", basename(f)),
    year      = file_year(f),
    valid_frac = as.numeric(n_valid / n_total),
    marsh_pct  = as.numeric(100 * n_marsh / n_valid)
  )
}
by_scene <- do.call(rbind, rows)
by_scene <- merge(by_scene, st_drop_geometry(ponds)[, c("pond_id", "breach_yr")], by = "pond_id")
by_scene$usable <- by_scene$valid_frac >= MIN_VALID
write.csv(by_scene, file.path(OUT_DIR, "marsh_by_scene.csv"), row.names = FALSE)

# Average the 1-2 scenes of each year (usable ones only)
ok <- by_scene[by_scene$usable, ]
by_year <- aggregate(marsh_pct ~ pond_id + year + breach_yr, data = ok, FUN = mean)
by_year$n_scenes <- aggregate(marsh_pct ~ pond_id + year, data = ok, FUN = length)$marsh_pct
by_year$t <- by_year$year - by_year$breach_yr          # years since breach
by_year <- by_year[order(by_year$pond_id, by_year$year), ]
write.csv(by_year, file.path(OUT_DIR, "marsh_by_year.csv"), row.names = FALSE)

# ---- 3. Logistic recovery curve per pond ---------------------------------------
#   marsh_pct(t) = K / (1 + exp(-r * (t - t0)))
#   K  = plateau (max marsh %), r = colonization rate (per year),
#   t0 = years since breach to reach half of K,
#   lag = t0 - 2/r = where the curve's steepest tangent crosses 0%
fit_one <- function(d) {
  d <- d[d$t >= FIT_FROM_T, ]                           # post-breach years only (default)
  if (nrow(d) < 5 || max(d$marsh_pct) < 5) return(NULL) # too little data or no recovery
  # Try several starting points and keep the best fit, so one poor first
  # guess doesn't make a pond fail to converge.
  starts <- expand.grid(r = c(0.2, 0.5, 1), t0 = c(2, 5, 8, 12))
  fit <- NULL; best_rss <- Inf
  for (i in seq_len(nrow(starts))) {
    f_i <- tryCatch(
      nls(marsh_pct ~ K / (1 + exp(-r * (t - t0))), data = d,
          start = list(K = min(100, max(d$marsh_pct) * 1.05),
                       r = starts$r[i], t0 = starts$t0[i]),
          algorithm = "port",
          lower = c(K = 1, r = 0.01, t0 = 0), upper = c(K = 100, r = 5, t0 = 40)),
      error = function(e) NULL)
    if (!is.null(f_i) && sum(resid(f_i)^2) < best_rss) {
      fit <- f_i; best_rss <- sum(resid(f_i)^2)
    }
  }
  if (is.null(fit)) return(NULL)
  p <- coef(fit)
  data.frame(pond_id = d$pond_id[1], K = p["K"], r = p["r"], t0 = p["t0"],
             lag = max(0, p["t0"] - 2 / p["r"]),   # <= 0 means no detectable lag
             rmse = sqrt(mean(resid(fit)^2)), n_years = nrow(d),
             K_at_limit = p["K"] > 99.5)
}

fits <- lapply(split(by_year, by_year$pond_id), fit_one)
params <- do.call(rbind, fits)
not_fit <- setdiff(unique(by_year$pond_id), params$pond_id)
if (length(not_fit)) cat("No logistic fit (too few years, no rise, or did not converge):",
                         paste(not_fit, collapse = ", "), "\n")
rownames(params) <- NULL
print(params, digits = 3)

# ---- 4. Figure: observed points + fitted curves -------------------------------
curve_df <- do.call(rbind, lapply(seq_len(nrow(params)), function(i) {
  p <- params[i, ]
  t <- seq(FIT_FROM_T, max(by_year$t), by = 0.1)
  data.frame(pond_id = p$pond_id, t = t,
             marsh_pct = p$K / (1 + exp(-p$r * (t - p$t0))))
}))

g <- ggplot(by_year, aes(t, marsh_pct, colour = pond_id)) +
  geom_vline(xintercept = 0, linetype = "dashed", colour = "grey50") +
  geom_point(aes(shape = t < FIT_FROM_T), size = 2) +
  scale_shape_manual(values = c(`FALSE` = 16, `TRUE` = 1),
                     labels = c("used in fit", "pre-breach (not fit)"), name = NULL) +
  geom_line(data = curve_df, linewidth = 0.9) +
  labs(x = "Years since breach", y = "Vegetated marsh (% of pond)", colour = "Pond",
       title = "Marsh recovery in breached South Bay salt ponds") +
  theme_minimal(base_size = 12)
print(g)
ggsave(file.path(OUT_DIR, "fig_recovery_curves.png"), g, width = 8, height = 5, dpi = 300)

# ---- 5. Hypothesis 2: elevation vs. recovery -----------------------------------
dem <- rast(DEM_TIF)
elev <- extract(dem, vect(st_transform(ponds, crs(dem))), fun = median, na.rm = TRUE)
ponds$elev_m <- elev[, 2]
h2 <- merge(params, st_drop_geometry(ponds)[, c("pond_id", "elev_m")], by = "pond_id")
write.csv(h2, file.path(OUT_DIR, "recovery_parameters.csv"), row.names = FALSE)

# With ~6 ponds, use a rank (Spearman) correlation and treat results as descriptive.
if (nrow(h2) >= 4) {
  print(cor.test(h2$elev_m, h2$lag, method = "spearman", exact = FALSE))
  print(cor.test(h2$elev_m, h2$r,   method = "spearman", exact = FALSE))
}

g2 <- ggplot(h2, aes(elev_m, lag, label = pond_id)) +
  geom_point(size = 3) + geom_text(vjust = -0.8) +
  labs(x = "Median pond elevation (m, NAVD88)", y = "Lag time (years since breach)",
       title = "Hypothesis 2: do higher ponds recover sooner?") +
  theme_minimal(base_size = 12)
print(g2)
ggsave(file.path(OUT_DIR, "fig_elevation_vs_lag.png"), g2, width = 6, height = 5, dpi = 300)
