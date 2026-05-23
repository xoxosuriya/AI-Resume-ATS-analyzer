import pickle
import numpy as np
import pandas as pd
import io
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.responses import HTMLResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware
import os

# --- Paths ---
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# --- Load Model & Scaler ---
with open(os.path.join(BASE_DIR, "model.pkl"), "rb") as f:
    model = pickle.load(f)

with open(os.path.join(BASE_DIR, "scaler.pkl"), "rb") as f:
    scaler = pickle.load(f)

# Pre-compute mean values for default feature filling.
# The model expects 36 features but the user only provides 5.
FEATURE_MEANS = scaler.mean_.copy()

# Feature index mapping (from scaler.feature_names_in_):
#  [12] Admission grade
#  [15] Debtor
#  [16] Tuition fees up to date  (inverse of debtor)
#  [19] Age at enrollment
#  [24] Curricular units 1st sem (approved)
#  [30] Curricular units 2nd sem (approved)
#
# Model classes: 0 = Dropout, 1 = Enrolled, 2 = Graduate
LABEL_MAP = {0: "Dropout", 1: "Dropout", 2: "Graduate"}

# --- App ---
app = FastAPI(title="AI Student Dropout Prediction System")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve static assets (CSS, JS)
app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")


# --- Schema ---
class StudentData(BaseModel):
    age: float
    admission_grade: float
    sem1_passed: float
    sem2_passed: float
    debtor: int  # 0 or 1


# --- Shared prediction logic ---
def _predict_one(age, admission_grade, sem1_passed, sem2_passed, debtor):
    features = FEATURE_MEANS.copy().reshape(1, -1)
    features[0, 19] = age
    features[0, 12] = admission_grade
    features[0, 24] = sem1_passed
    features[0, 30] = sem2_passed
    features[0, 15] = debtor
    features[0, 16] = 1 - debtor
    features[0, 22] = max(sem1_passed, features[0, 22])
    features[0, 28] = max(sem2_passed, features[0, 28])
    scaled = scaler.transform(features)
    prediction = model.predict(scaled)
    return LABEL_MAP.get(int(prediction[0]), "Dropout")


def _build_reasons(age, admission_grade, sem1_passed, sem2_passed, debtor):
    reasons = []
    if sem1_passed < 3:
        reasons.append(f"Only {int(sem1_passed)} subject(s) passed in Sem 1 — severe academic underperformance.")
    elif sem1_passed < 5:
        reasons.append(f"Passed {int(sem1_passed)} subjects in Sem 1 — below expected threshold.")
    if sem2_passed < 3:
        reasons.append(f"Only {int(sem2_passed)} subject(s) passed in Sem 2 — continued academic struggle.")
    elif sem2_passed < 5:
        reasons.append(f"Passed {int(sem2_passed)} subjects in Sem 2 — insufficient progress.")
    if admission_grade < 120:
        reasons.append(f"Admission grade {admission_grade:.1f} is below average — weaker academic foundation.")
    elif admission_grade < 140:
        reasons.append(f"Admission grade {admission_grade:.1f} is moderate — marginal risk factor.")
    if debtor == 1:
        reasons.append("Pending financial dues — financial stress is a major dropout driver.")
    if age > 25:
        reasons.append(f"Enrolled at age {int(age)} — mature-age students face competing responsibilities.")
    if not reasons:
        reasons.append("Combination of factors collectively indicate dropout risk.")
    return reasons


# --- Routes ---
@app.get("/", response_class=HTMLResponse)
async def home():
    html_path = os.path.join(BASE_DIR, "templates", "index.html")
    return FileResponse(html_path, media_type="text/html")


@app.get("/health")
async def health():
    return {"status": "ok", "message": "AI Student Dropout Prediction API is running"}


@app.post("/predict")
async def predict(data: StudentData):
    result = _predict_one(data.age, data.admission_grade, data.sem1_passed, data.sem2_passed, data.debtor)
    return {"result": result}


@app.post("/predict-bulk")
async def predict_bulk(file: UploadFile = File(...)):
    if not file.filename.lower().endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Invalid file type. Upload .xlsx or .xls.")

    contents = await file.read()
    try:
        df = pd.read_excel(io.BytesIO(contents))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not read Excel file: {str(e)}")

    df.columns = df.columns.str.strip().str.lower().str.replace(" ", "_")

    name_col = None
    for c in ("name", "student_name"):
        if c in df.columns:
            name_col = c
            break

    required = ["age", "admission_grade", "sem1_passed", "sem2_passed", "debtor"]
    missing = [c for c in required if c not in df.columns]
    if missing:
        raise HTTPException(status_code=400,
            detail=f"Missing column(s): {', '.join(missing)}. Need: name(optional), age, admission_grade, sem1_passed, sem2_passed, debtor")

    total = len(df)
    dropouts = []

    for idx, row in df.iterrows():
        try:
            age = float(row["age"])
            ag = float(row["admission_grade"])
            s1 = float(row["sem1_passed"])
            s2 = float(row["sem2_passed"])
            dbt = int(row["debtor"])
            nm = str(row[name_col]).strip() if name_col else f"Student {idx + 1}"

            result = _predict_one(age, ag, s1, s2, dbt)
            if result == "Dropout":
                dropouts.append({
                    "row": idx + 2, "name": nm, "age": age,
                    "admission_grade": ag, "sem1_passed": s1,
                    "sem2_passed": s2, "debtor": dbt,
                    "reasons": _build_reasons(age, ag, s1, s2, dbt)
                })
        except (ValueError, KeyError):
            continue

    return {"total": total, "dropout_count": len(dropouts),
            "graduate_count": total - len(dropouts), "dropouts": dropouts}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=True)
