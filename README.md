# RACEINTEL. V4.2 — Motorsport Intelligence
Independent, non-commercial educational portfolio project by Yağız Ersal. Not affiliated with Formula 1, FIA, or any team.

## Run locally
`python -m http.server 8000 --directory docs` then open http://localhost:8000.
The supplied static HTML/CSS/JS, archive JSON, portraits and trained model are self-contained. HTTP is required; double-clicking index.html is not equivalent.

## Publish on a personal GitHub Pages account
1. Create a free personal GitHub account and public repository named f1-race-intelligence.
2. Unzip and upload the contents of this project folder to main. The docs folder (including captures, replay, portraits and .nojekyll) is the published directory.
3. In repository Settings → Pages choose Deploy from a branch, main, /docs and Save. Wait for the deployment.
4. Open the exact address GitHub displays, expected pattern https://YOUR-USERNAME.github.io/f1-race-intelligence/. Verify in a signed-out browser and on mobile before posting. GitHub's terms and availability apply; no service can guarantee perpetual uptime.
5. No paid API, server, domain or per-prediction compute is required. Preserve source/portrait credits and confirm redistribution terms for the data before a public launch. Do not upload workplace data.

## Data coverage
OpenF1 historical archive, 2024 (24 GPs for ML; 4 showcase races, Bahrain/Japan/Imola/Monaco). Across 80 race-driver combinations: 272,520 archived car samples + 272,520 GPS observations and 4,470 timed lap windows. New archives select one observed point per 2 s bucket; timestamps are preserved, no interpolation. A few legacy high-frequency excerpts are retained. Recorded interval samples retained approximately every 5 s. Opening excerpts may cover a partial lap. Source: https://openf1.org/docs/. Driver career totals and seasons through 2024: F1DB v2026.23.0, CC BY 4.0, https://github.com/f1db/f1db ; https://creativecommons.org/licenses/by/4.0/. Portrait licenses: docs/PHOTO_CREDITS.txt. Car and banner illustrations are AI-generated, representative and not real team car photos.

## Model and reproducibility
Python 3 with training/requirements.txt. 10 features from 3 clean consecutive laps and tire/race-progress data; target is next clean lap duration minus preceding median. Train/validation/calibration/test split by race chronology (14/3/2/5, 10,992/2,767/1,718/3,583 eligible examples). Gradient Boosting wins validation MAE 0.3509 s; test MAE 0.4549 s vs 0.4324 s median baseline (worse), RMSE 0.7351 vs 0.7800 (better). Random Forest test MAE 0.4194, XGBoost 0.4662; do not reselect on final test. Empirical 90% residual interval ±0.8416 s achieved 84.12% on held-out races. Four showcase races are training races. No live data/trading or actual team strategy recommendation.
- Provided docs/data.json retains verified V3 base archive. To reproduce new V4 model and static archive from the supplied package: `pip install -r training/requirements.txt`, `python training/collect_v4.py`, `python training/train_v4.py docs`, `python training/build_v4_data.py docs`. Run sequentially. The collector requests full 24-race lap/stint data, 4 showcase archives and timing events; cached data are not included. Source availability and historical API terms may change. Several minutes of collection and network access may be needed. The supplied data.json is needed by the archive packaging step, because it contains previously prepared base timing metadata, portraits and original high-frequency excerpts.
- Original V3 collection and model scripts are provided as historical build reference, not the V4 training command. The V4 model is independently trained on the 24-race archive. 
- training/metrics_v4.json reports exact benchmark and split keys; exports/holdout_v4.csv contains all 3,583 held-out predictions, measured times, median baselines and interval bounds. exports/race_laps.csv and races.csv are legacy timing extracts (V3). V4 train_v4.py exports model.json plus metrics/CSV.
- Browser inference evaluates tree weights and leaves locally; model was trained using scikit-learn, not a pretrained LLM. Strategy uses a separate Huber regression of centered tire-age/lap-pace observations, plus bounded slope and compound-offset assumptions and an observed pit-loss proxy. Race replay is playback of archived timestamps, not a learned simulator. 
- See the accompanying Turkish technical report for methodology and interview answers.

## V4.1 selection QA
Read QA_TEST_RESULTS_TR.md. `node qa/qa_logic.cjs` reruns the selection/calculation tests using the included processed-data fixture. `python qa/qa_data.py` independently checks the data and produces the fixture after the raw historical archive is regenerated (requires the collector, NumPy and Pillow). Raw data are not included.

## V4.2 pace comparison
The previous relative-index radar is replaced by a diverging seconds-delta chart. The selected race, two drivers and race lap determine the actual fastest clean lap, median of clean laps and three sector durations from each driver's fastest clean lap through the selected lap. A common symmetric axis and explicit numeric differences show real relative pace. Missing values are not treated as zero, and ties are marked at millisecond precision. The career totals are still independent of race-lap selection. No retraining or model change was needed.
Run `node qa/qa_pace.cjs` to check all 95,380 race/ordered-driver-pair/lap combinations against direct calculations over the included archive.
