from datetime import datetime
from typing import Literal
from fastapi import FastAPI
from pydantic import BaseModel, Field

app = FastAPI(title="MediCore Analytics", version="1.0.0",
              description="Operational analytics over synthetic data only. Not for clinical decisions.")

class Appointment(BaseModel):
    starts_at: datetime
    ends_at: datetime
    status: Literal["scheduled", "confirmed", "cancelled", "completed", "waitlisted"]

class WaitSample(BaseModel):
    arrival_at: datetime
    seen_at: datetime

class LabSample(BaseModel):
    ordered_at: datetime
    completed_at: datetime

class AnalyticsRequest(BaseModel):
    appointments: list[Appointment] = Field(default_factory=list, max_length=10000)
    wait_samples: list[WaitSample] = Field(default_factory=list, max_length=10000)
    lab_samples: list[LabSample] = Field(default_factory=list, max_length=10000)

@app.get("/health")
def health():
    return {"success": True, "service": "medicore-analytics"}

@app.post("/analytics/summary")
def summary(payload: AnalyticsRequest):
    active = [a for a in payload.appointments if a.status != "cancelled"]
    booked_minutes = sum(max(0, int((a.ends_at-a.starts_at).total_seconds()/60)) for a in active)
    wait_minutes = [(s.seen_at-s.arrival_at).total_seconds()/60 for s in payload.wait_samples
                    if s.seen_at >= s.arrival_at]
    lab_hours = [(s.completed_at-s.ordered_at).total_seconds()/3600 for s in payload.lab_samples
                 if s.completed_at >= s.ordered_at]
    return {
        "appointment_count": len(payload.appointments),
        "active_appointment_count": len(active),
        "appointment_utilization_minutes": booked_minutes,
        "average_wait_minutes": round(sum(wait_minutes)/len(wait_minutes), 2) if wait_minutes else None,
        "average_lab_turnaround_hours": round(sum(lab_hours)/len(lab_hours), 2) if lab_hours else None,
        "data_note": "Synthetic operational metrics only; no diagnosis or treatment recommendations."
    }
