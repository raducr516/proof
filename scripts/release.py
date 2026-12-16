"""Build two agent-specific ZIPs and checksums from a reviewed checkout."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "package.json").read_text())["version"]


def build(output):
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise SystemExit("Use an empty output directory.")
    checksums = []
    with tempfile.TemporaryDirectory() as work:
        for agent in ("codex", "claude"):
            installed = subprocess.check_output(
                ["node", ROOT / "install.mjs", agent, work], text=True
            ).strip()
            skill = Path(installed)
            package = output / f"proof-{agent}-v{VERSION}.zip"
            sources = [skill / name for name in (
                "LICENSE", "SKILL.md", "agents/openai.yaml", "references/setup.md"
            )] + sorted((skill / "scripts").glob("*.mjs"))
            with ZipFile(package, "x") as archive:
                for source in sources:
                    if source.is_symlink() or not source.is_file():
                        raise ValueError(f"Invalid source: {source.name}")
                    info = ZipInfo(source.relative_to(skill.parent).as_posix())
                    info.create_system = 3
                    info.external_attr = (0o100755 if source.name == "proof.mjs" else 0o100644) << 16
                    archive.writestr(info, source.read_bytes(), compress_type=ZIP_DEFLATED)
            with ZipFile(package) as archive:
                extracted = Path(work) / agent
                archive.extractall(extracted)
                help_text = subprocess.check_output(
                    ["node", extracted / "proof/scripts/proof.mjs", "--help"], text=True
                )
                if not json.loads(help_text)["usage"]:
                    raise ValueError("Missing CLI usage")
            checksums.append(f"{hashlib.sha256(package.read_bytes()).hexdigest()}  {package.name}")
    (output / "SHA256SUMS").write_text("\n".join(checksums) + "\n")
    print("\n".join(checksums))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python3 scripts/release.py EMPTY_DIRECTORY")
    build(Path(sys.argv[1]))
