import pytest
from fastapi.testclient import TestClient
from app.config import get_settings
from app.main import app


@pytest.fixture(autouse=True)
def isolate(monkeypatch, tmp_path):
    import os
    from app.config import Settings

    monkeypatch.chdir(tmp_path)
    monkeypatch.setitem(Settings.model_config, "env_file", None)
    for key in list(os.environ):
        if key.upper().startswith("AI_STUDY_"):
            monkeypatch.delenv(key)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("AI_STUDY_DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    with TestClient(app) as test_client:
        yield test_client
    get_settings.cache_clear()
