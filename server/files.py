"""Tailscale reads. Only the path, literal search text and file glob come from the guest."""

import os
import subprocess
import sys
from pathlib import Path

roots = [Path(root).expanduser().resolve() for root in config["roots"]]
cmd, args = config["command"], config["params"]
if cmd == "roots":
    print(*roots, sep="\n")
    sys.exit()

path = Path(args[1] if cmd == "rg" else args[0]).expanduser().resolve(strict=True)
if not any(path == root or root in path.parents for root in roots):
    raise ValueError("Outside source")
if cmd == "ls":
    for name in sorted(os.listdir(path)):
        print(name)
elif cmd == "cat" and path.is_file():
    sys.stdout.buffer.write(path.read_bytes())
elif cmd in ("rg", "find") and (path.is_dir() or path.is_file()):
    mode = ["-HniF", "-e", args[0]] if cmd == "rg" else ["--files", "-g", args[1]]
    result = subprocess.run(
        ["rg", "--no-config", "--hidden", "--no-ignore", *mode, "--", str(path)]
    )
    if result.returncode not in (0, 1):
        sys.exit(1)
else:
    raise ValueError("Unknown operation")
