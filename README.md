# RACEINTEL. — Motorsport Intelligence

An independent, non-commercial analytics portfolio project by Yağız Ersal, exploring historical motorsport data, interactive visualization and machine learning.

**[Open the live application](https://yagizersal.github.io/race-intelligence/)**

## Explore the platform

- **Race Overview:** race order, lap times, tire compounds, recorded car data and next-clean-lap forecasts.
- **Driver Comparison:** head-to-head pace and sector differences, plus career statistics through 2024.
- **Telemetry Analytics:** archived speed, RPM, gear, throttle, brake and GPS measurements.
- **Pit & Tire Strategy:** interactive one- and two-stop scenarios under explicit assumptions.
- **Race Replay:** synchronized playback of historical GPS observations; missing positions are not interpolated.
- **Model:** model selection, independent holdout evaluation, feature importance and uncertainty.

## Data and architecture

The four interactive showcase races are Bahrain, Japan, Imola and Monaco in the 2024 season. The model used historical lap and stint observations across 24 Grands Prix. The application displays recorded data, not a live race feed.

The prepared archive contains 80 race-driver combinations, 272,520 sampled car observations, 272,520 GPS observations and 4,470 timed lap windows. Most additional telemetry was sampled into two-second time buckets; the original observation timestamps are preserved.

- Python, pandas, NumPy, scikit-learn and XGBoost for data preparation and model experimentation.
- HTML, CSS, JavaScript and Canvas for the frontend.
- Static JSON and exported tree weights for browser-side inference.
- GitHub Pages for static hosting; no server, paid inference endpoint or API key is needed to open the demo.

## Machine learning approach

Gradient Boosting regression was trained from scratch using scikit-learn. The target is the next clean lap duration relative to the median of the preceding three clean laps. Inputs include recent pace, tire compound, tire age and race progress. The high-frequency telemetry is displayed separately and is not a trained-model feature.

The 24 race groups were split chronologically into 14 training, 3 validation, 2 calibration and 5 independent holdout races. The final model was chosen by validation MAE, not by the holdout test.

| Holdout results (3,583 eligible lap observations) | MAE | RMSE |
|---|---:|---:|
| Gradient Boosting | 0.4549 s | 0.7351 s |
| Recent-median baseline | 0.4324 s | 0.7800 s |

The model has lower RMSE but higher MAE than the baseline. A simple baseline remains competitive. The empirical 90% target interval has an observed holdout coverage of 84.12%, not a guaranteed confidence level.

Tire-age pace trends use a separate Huber regression. The strategy simulator combines learned trends with explicit compound-offset and pit-loss assumptions; race regulations, traffic, safety cars, weather and track position are not fully optimized. The race replay plays back recorded timestamps, rather than predicting race outcomes. The four showcase races are training races, not an independent test.

## Reproducibility and quality

- [Training code](training/) and [benchmark metrics](training/metrics_v4.json).
- [V4.2 test report (Turkish)](QA_TEST_RESULTS_TR.md): independent calculation checks across 95,380 race, ordered-driver-pair and lap combinations, plus regression tests of telemetry, strategy, replay and model data.
- The public repository does not contain the separate raw-data caches, standalone export directory or local QA fixtures.
- To run the published static application locally: `python -m http.server 8000 --directory docs`, then open http://localhost:8000/.
- The training workflow requires the permitted historical source data and the dependencies in `training/requirements.txt`. The V4 scripts are `collect_v4.py`, `train_v4.py` and `build_v4_data.py`. Verify source permissions and availability before regenerating archives; API rate limits apply.

## Data sources and attribution

- Historical telemetry, timing and session data: [OpenF1](https://openf1.org/), an independent, unofficial provider.
- Career statistics: [F1DB](https://github.com/f1db/f1db), version 2026.23.0, [CC BY 4.0 as stated by the project](https://creativecommons.org/licenses/by/4.0/).
- Driver portraits: Wikimedia Commons; see [image credits and individual licenses](docs/PHOTO_CREDITS.txt). Portraits are framed/resized; their photo dates may differ from the selected race.
- The representative car and banner illustrations are AI-generated, not actual team car photographs.

This is an independent educational concept project and is not affiliated with, endorsed by or sponsored by Formula 1, the FIA, or any team. Third-party rights remain with their respective owners; this repository does not grant a blanket license to redistribute source data or photos. Historical analysis and hypothetical strategies are not official race predictions or betting recommendations.
