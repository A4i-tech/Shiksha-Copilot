import re

import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.config import parse_origins


client = TestClient(app)


class TestRootEndpoints:
    """Tests for root and health endpoints."""

    def test_health_check_endpoint(self):
        """Test the health check endpoint."""
        response = client.get("/health")

        assert response.status_code == 200
        data = response.json()
        assert "status" in data
        assert "service" in data
        assert data["status"] == "healthy"


class TestMCPConfiguration:
    """Tests for MCP configuration."""

    def test_mcp_instance_created(self):
        """Test MCP instance is created."""
        from app.main import mcp

        # MCP should be initialized
        assert mcp is not None
        assert hasattr(mcp, "name")

    def test_mcp_app_created(self):
        """Test MCP HTTP app is created."""
        from app.main import mcp_app

        assert mcp_app is not None


class TestAppConfiguration:
    """Tests for FastAPI app configuration."""

    def test_app_has_cors_middleware_allows_configured_origin_only(self):
        """Allowed origin gets the CORS header back, a foreign one does not."""
        response = client.options(
            "/health",
            headers={
                "Origin": "http://localhost:4200",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert response.headers.get("access-control-allow-origin") == "http://localhost:4200"

        response = client.options(
            "/health",
            headers={
                "Origin": "https://evil.example",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert "access-control-allow-origin" not in response.headers

    def test_parse_origins_strips_spaces_and_drops_empties(self):
        assert parse_origins("https://a.com, https://b.com,") == [
            "https://a.com",
            "https://b.com",
        ]

    def test_parse_origins_rejects_empty(self):
        with pytest.raises(ValueError, match="empty list"):
            parse_origins("")
        with pytest.raises(ValueError, match="empty list"):
            parse_origins("   ")

    @pytest.mark.parametrize(
        "entry",
        [
            "not-a-url",
            "https://a.com/",
            "https://a.com/app",
            "https://a.com?x=1",
            "*",
            "https://A.com",
            "https://u@a.com",
            "https://a.com:",
            "https://a.com:abc",
        ],
    )
    def test_parse_origins_rejects_non_exact_origin(self, entry):
        with pytest.raises(ValueError, match=re.escape(entry)):
            parse_origins(entry)

    def test_app_includes_chat_router(self):
        """Test that chat router is included."""
        from app.main import app

        # Check routes are registered
        routes = [route.path for route in app.routes]
        assert any("/chat" in route for route in routes)

    def test_app_includes_question_paper_router(self):
        """Test that question paper router is included."""
        from app.main import app

        routes = [route.path for route in app.routes]
        assert any("/question-paper" in route for route in routes)

    def test_app_title_and_version(self):
        """Test app has correct title and version."""
        from app.main import app

        assert app.title is not None
        assert app.version is not None

    def test_app_has_mcp_state(self):
        """Test that app has MCP app in state."""
        from app.main import app

        assert hasattr(app.state, "MCP_APP")
        assert app.state.MCP_APP is not None
