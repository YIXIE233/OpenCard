"""Check a UI worktree against the integration tree's generated declarations, without building Rust."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
BRIDGE = ROOT / ".nsh/types/opencard-native.d.ts"


def check(scene, base, tsc):
    if not BRIDGE.is_file():
        raise ValueError("Run nsh check in the integration tree first")
    digest = hashlib.sha256(BRIDGE.read_bytes()).hexdigest()
    config = json.loads((scene / "tsconfig.json").read_text(encoding="utf-8"))
    if config != json.loads((ROOT / "tsconfig.json").read_text(encoding="utf-8")):
        raise ValueError("Scene tsconfig changed; use the native integration checks")
    # Do not substitute the integration bridge for a branch that modifies the contract.
    revision = subprocess.check_output(
        ["git", "rev-parse", "--verify", "--end-of-options", base + "^{commit}"], cwd=scene, text=True
    ).strip()
    subprocess.run(["git", "merge-base", "--is-ancestor", revision, "HEAD"], cwd=scene, check=True)
    inputs = ["ext", "crates", "nsh.json", "Cargo.toml", "Cargo.lock", ".cargo"]
    changes = subprocess.check_output(["git", "diff", "--name-only", revision, "--", *inputs], cwd=scene)
    added = subprocess.check_output(["git", "ls-files", "--others", "--exclude-standard", "--", *inputs], cwd=scene)
    if changes or added:
        raise ValueError("Native inputs changed since the common base; run nsh check on the integrated revision")
    print(f"{scene.name}: base={revision[:12]} integration bridge SHA-256={digest}", flush=True)
    # Relative paths in the inherited NSH config point to the integration tree. Only
    # app source globs move. No declarations, symlinks or build outputs in the scene.
    with tempfile.TemporaryDirectory(prefix="oc-scene-") as temp:
        path = Path(temp) / "tsconfig.json"
        config["extends"] = (ROOT / ".nsh/tsconfig.json").as_posix()
        config["include"] = [(scene / glob).as_posix() for glob in config["include"]]
        path.write_text(json.dumps(config), encoding="utf-8")
        result = subprocess.run([tsc, "-p", path, "--noEmit", "--pretty", "false", "--listFiles"],
                                cwd=scene, stdout=subprocess.PIPE, encoding="utf-8")
    files = set()
    for line in result.stdout.splitlines():
        if line.endswith((".ts", ".tsx")) and Path(line).is_absolute():
            files.add(Path(line))
        else:
            print(line)
    if result.returncode:
        return result.returncode
    if BRIDGE not in files or scene / "App.tsx" not in files or scene / "App.test.tsx" not in files:
        raise ValueError("Missing scene sources or integration bridge in the compiler inputs")
    if scene != ROOT and any(path.is_relative_to(ROOT / "src") or path == ROOT / "App.tsx" for path in files):
        raise ValueError("Compiler mixed integration and scene sources")
    if hashlib.sha256(BRIDGE.read_bytes()).hexdigest() != digest:
        raise ValueError("Integration bridge changed during the check; retry with a stable declaration")
    print(f"{scene.name}: {len(files)} compiler inputs; preliminary UI check only")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene", type=Path)
    parser.add_argument("--base", required=True, help="Shared commit at scene dispatch")
    parser.add_argument("--tsc", default="tsc", help="Path to NSH's TypeScript compiler")
    args = parser.parse_args()
    try:
        sys.exit(check(args.scene.resolve(), args.base, args.tsc))
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(f"scene_check: {exc}")
