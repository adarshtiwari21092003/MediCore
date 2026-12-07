from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_health():
    assert client.get('/health').status_code == 200

def test_empty_summary():
    response = client.post('/analytics/summary', json={})
    assert response.status_code == 200
    assert response.json()['appointment_count'] == 0
    assert response.json()['average_wait_minutes'] is None

def test_rejects_invalid_dates():
    response = client.post('/analytics/summary', json={'appointments':[{'starts_at':'bad'}]})
    assert response.status_code == 422
