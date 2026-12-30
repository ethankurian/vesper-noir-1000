#!/usr/bin/env python3
"""Convenience smoke runner: same suite as run_ui.py --quick (skips long decay waits)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.argv = [sys.argv[0], "--quick"] + [a for a in sys.argv[1:] if a != "--quick"]
import run_ui  # noqa: E402
if __name__ == "__main__":
    sys.exit(run_ui.main())
