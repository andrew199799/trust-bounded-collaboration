"""Verification tests for the L0 TBC Method documentation tier."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
METHOD_DIR = ROOT / "method"
EXPECTED_FILES = (
    "README.md",
    "GOVERNANCE_PROFILE.md",
    "AGENTS.md",
    "PROJECT_MEMORY.md",
)

_LOCAL_ABS_PATH_RE = re.compile(r"(?:[A-Za-z]:\\|/Users/|/home/)")
_GITHUB_URL_RE = re.compile(r"https://github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)")


def test_method_files_exist_and_non_empty():
    for name in EXPECTED_FILES:
        path = METHOD_DIR / name
        assert path.is_file(), f"Missing method file: {name}"
        text = path.read_text(encoding="utf-8")
        assert len(text.strip()) > 200


def test_method_readme_covers_core_walkthroughs_and_tiers():
    text = (METHOD_DIR / "README.md").read_text(encoding="utf-8")
    for required in (
        "GOVERNANCE_PROFILE.md",
        "AGENTS.md",
        "PROJECT_MEMORY.md",
        "Six Paper Adoption Walkthroughs",
        "ANTI_BUREAUCRACY",
        "AUTHORITY_LEAKAGE",
        "tbc_kernel",
        "tbc_workbench",
    ):
        assert required in text, f"Missing expected section/term: {required}"


def test_method_templates_pass_generic_public_hygiene():
    allowed_repos = {"andrew199799/trust-bounded-collaboration"}
    for name in EXPECTED_FILES:
        text = (METHOD_DIR / name).read_text(encoding="utf-8")
        assert not _LOCAL_ABS_PATH_RE.search(text), f"Local path pattern found in method/{name}"
        found_repos = set(_GITHUB_URL_RE.findall(text))
        unexpected = found_repos - allowed_repos
        assert not unexpected, f"Unexpected external repository reference(s) in method/{name}: {unexpected}"
        assert "import tbc" not in text, f"Method doc method/{name} must remain zero-code"
