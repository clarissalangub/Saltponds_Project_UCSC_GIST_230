# 02_tide_screen.R -------------------------------------------------------------
# Step 3: attach tide stage to each candidate Landsat scene and pick the best
# low-tide scene(s) per year.
#
# INPUT : scene_inventory.csv  (from 01_scene_inventory.js, via Google Drive)
# OUTPUT: scene_inventory_tides.csv  (all scenes + tide_m_mllw)
#         selected_scenes.csv        (scenes to paste into 03_export_scenes.js)
#
# Tide source: NOAA CO-OPS API, astronomical predictions (hourly, MLLW, metres)
# at station 9414575 Coyote Creek, Alviso Slough. Predictions are used instead
# of observations because the observed record at this gauge has gaps;
# swap PRODUCT to "hourly_height" to use verified observations where they exist.
# ------------------------------------------------------------------------------

# ---- Settings ----------------------------------------------------------------
INVENTORY_CSV   <- "scene_inventory.csv"
STATION         <- "9414575"   # Coyote Creek, CA (alt: 9414523 Redwood City)
PRODUCT         <- "predictions"
TIDE_MAX_M      <- 1.0         # keep scenes at or below this level (m above MLLW)
MIN_CLEAR_PCT   <- 80          # minimum clear-pixel % inside the AOI
SCENES_PER_YEAR <- 2

# ---- Read the scene inventory -------------------------------------------------
scenes <- read.csv(INVENTORY_CSV, stringsAsFactors = FALSE)
scenes$time_utc <- as.POSIXct(scenes$time_utc, format = "%Y-%m-%d %H:%M:%S", tz = "UTC")
scenes <- scenes[order(scenes$time_utc), ]
cat(nrow(scenes), "candidate scenes,", length(unique(scenes$year)), "years\n")

# ---- Download hourly tide for each year's Jun–Sep window -----------------------
get_tide_year <- function(yr) {
  url <- paste0(
    "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter",
    "?begin_date=", yr, "0601",
    "&end_date=",   yr, "0930",
    "&station=",    STATION,
    "&product=",    PRODUCT,
    if (PRODUCT == "predictions") "&interval=h" else "",
    "&datum=MLLW&time_zone=gmt&units=metric",
    "&application=saltpond_marsh_project&format=csv"
  )
  out <- tryCatch(read.csv(url, check.names = FALSE, stringsAsFactors = FALSE),
                  error = function(e) NULL)
  if (is.null(out) || ncol(out) < 2) {
    warning("No tide data for ", yr)
    return(NULL)
  }
  data.frame(
    time  = as.POSIXct(out[[1]], format = "%Y-%m-%d %H:%M", tz = "UTC"),
    level = as.numeric(out[[2]])
  )
}

years <- sort(unique(scenes$year))
tide  <- do.call(rbind, lapply(years, function(y) { Sys.sleep(0.5); get_tide_year(y) }))
tide  <- tide[!is.na(tide$time) & !is.na(tide$level), ]
write.csv(tide, "tide_hourly.csv", row.names = FALSE)   # keep a copy for the paper

# ---- Interpolate tide to each scene's acquisition time -------------------------
scenes$tide_m_mllw <- approx(as.numeric(tide$time), tide$level,
                             xout = as.numeric(scenes$time_utc))$y
write.csv(scenes, "scene_inventory_tides.csv", row.names = FALSE)

# ---- Select scenes --------------------------------------------------------------
ok <- subset(scenes, aoi_clear_pct >= MIN_CLEAR_PCT &
                     !is.na(tide_m_mllw) & tide_m_mllw <= TIDE_MAX_M)

# Rank within year: lowest tide first, then clearest.
ok <- ok[order(ok$year, ok$tide_m_mllw, -ok$aoi_clear_pct), ]
selected <- do.call(rbind, lapply(split(ok, ok$year), head, SCENES_PER_YEAR))
write.csv(selected, "selected_scenes.csv", row.names = FALSE)

# Years with nothing usable -> use the annual composite from 03_export_scenes.js
missing_years <- setdiff(min(years):max(years), unique(selected$year))
cat("Selected", nrow(selected), "scenes across", length(unique(selected$year)), "years\n")
cat("Years needing composite fallback:", paste(missing_years, collapse = ", "), "\n")

# Paste-ready list for 03_export_scenes.js
cat("\nvar SELECTED = [\n", paste0("  '", selected$scene_id, "'", collapse = ",\n"), "\n];\n")

# ---- Quick diagnostic plot ------------------------------------------------------
plot(scenes$time_utc, scenes$tide_m_mllw, pch = 16, col = "grey60",
     xlab = "Acquisition date", ylab = "Tide at overpass (m above MLLW)",
     main = "Tide stage at Landsat overpass")
points(selected$time_utc, selected$tide_m_mllw, pch = 16, col = "firebrick")
abline(h = TIDE_MAX_M, lty = 2)
legend("topleft", c("candidate", "selected"), pch = 16,
       col = c("grey60", "firebrick"), bty = "n")
