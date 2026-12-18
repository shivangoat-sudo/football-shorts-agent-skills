#!/usr/bin/env python3
"""Static validation for the interactive Touchline Colab notebook."""
import ast
import json
from pathlib import Path

NOTEBOOK = Path("notebooks/Touchline_AI_Video_Colab.ipynb")


def main() -> None:
    notebook = json.loads(NOTEBOOK.read_text(encoding="utf-8"))
    if notebook.get("nbformat") != 4 or not isinstance(notebook.get("cells"), list):
        raise SystemExit("Invalid or unsupported notebook structure.")

    python_cells = 0
    for index, cell in enumerate(notebook["cells"]):
        if cell.get("cell_type") != "code":
            continue
        source = "".join(cell.get("source", []))
        # Colab shell escapes are valid notebook syntax but not Python AST syntax.
        python_source = "\n".join(
            line for line in source.splitlines()
            if not line.lstrip().startswith("!")
        )
        if python_source.strip():
            ast.parse(python_source, filename=f"{NOTEBOOK}:cell-{index}")
            python_cells += 1

    if python_cells == 0:
        raise SystemExit("Notebook contains no executable Python cells.")

    all_source = "\n".join(
        "".join(cell.get("source", []))
        for cell in notebook["cells"]
        if cell.get("cell_type") == "code"
    )
    required = (
        "Wan-AI/Wan2.1-T2V-1.3B-Diffusers",
        "duration_tolerance",
        "stream.get('codec_name') != 'h264'",
        "hashlib.sha256()",
        "files.download(str(output))",
    )
    missing = [item for item in required if item not in all_source]
    if missing:
        raise SystemExit("Notebook is missing required render checks: " + ", ".join(missing))

    print(f"Notebook valid: {python_cells} Python cells parsed; render checks present.")


if __name__ == "__main__":
    main()
