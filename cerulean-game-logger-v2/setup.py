#!/usr/bin/env python3

import argparse
import json
import os
import secrets
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
BUILD_DIR = os.path.join(ROOT, ".setup-build")
IS_WINDOWS = os.name == "nt"


def line(text=""):
    print(text, flush=True)


def step(number, total, title):
    line()
    line(f"== {number}/{total} {title}")


def ok(text):
    line(f"  ok    {text}")


def info(text):
    line(f"  info  {text}")


def warn(text):
    line(f"  warn  {text}")


def die(message, hint=None):
    sys.stderr.write(f"\n  error {message}\n")
    if hint:
        sys.stderr.write(f"        {hint}\n")
    raise SystemExit(1)


def find_tool(name):
    candidates = [f"{name}.cmd", f"{name}.exe", name] if IS_WINDOWS else [name]
    for candidate in candidates:
        path = shutil.which(candidate)
        if path:
            return path
    return None


def run(cmd, cwd=ROOT, env=None, stream=False, check=True):
    try:
        if stream:
            result = subprocess.run(cmd, cwd=cwd, env=env)
            stdout, stderr = "", ""
        else:
            result = subprocess.run(
                cmd,
                cwd=cwd,
                env=env,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            stdout, stderr = result.stdout or "", result.stderr or ""
    except FileNotFoundError as err:
        die(f"could not start {cmd[0]}: {err}")
    if check and result.returncode != 0:
        details = "\n".join((stdout + "\n" + stderr).strip().splitlines()[-12:])
        die(f"command failed ({result.returncode}): {' '.join(cmd)}", details or None)
    return result


def read_json(relative):
    path = os.path.join(ROOT, relative)
    try:
        with open(path, "r", encoding="utf-8") as handle:
            raw = handle.read()
    except OSError:
        die(f"missing {relative}")
    try:
        return json.loads(raw)
    except json.JSONDecodeError as err:
        die(f"{relative} is not valid JSON: {err}")


def parse_env_file(path):
    values = {}
    with open(path, "r", encoding="utf-8") as handle:
        for raw_line in handle:
            stripped = raw_line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                continue
            name, value = stripped.split("=", 1)
            values[name.strip()] = value.strip().strip('"').strip("'")
    return values


def replace_env_value(text, name, value):
    lines = text.splitlines()
    found = False
    for index, raw_line in enumerate(lines):
        if raw_line.strip().startswith(f"{name}="):
            lines[index] = f"{name}={value}"
            found = True
            break
    if not found:
        lines.append(f"{name}={value}")
    return "\n".join(lines) + "\n"


def ensure_env():
    env_path = os.path.join(ROOT, ".env")
    example_path = os.path.join(ROOT, ".env.example")
    created = not os.path.exists(env_path)
    if created:
        if not os.path.exists(example_path):
            die("missing .env.example")
        with open(example_path, "r", encoding="utf-8") as handle:
            text = handle.read()
    else:
        with open(env_path, "r", encoding="utf-8") as handle:
            text = handle.read()

    values = parse_env_file(env_path) if not created else {}
    changed = created
    generated = []
    for name in ("GAME_LOGGER_WRITE_KEY", "GAME_LOGGER_READ_KEY"):
        current = values.get(name, "")
        if (not current) or ("replace-with" in current.lower()) or current.strip() == "":
            text = replace_env_value(text, name, secrets.token_hex(32))
            changed = True
            generated.append(name)

    if changed:
        with open(env_path, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
        try:
            os.chmod(env_path, 0o600)
        except OSError:
            pass

    if created:
        ok(".env created from .env.example")
    elif changed:
        ok(".env updated")
    else:
        ok(".env already has logger keys")

    if generated:
        ok(f"generated {', '.join(generated)} (not printed)")

    values = parse_env_file(env_path)
    storage_url = values.get("UPSTASH_REDIS_REST_URL", "") or values.get("KV_REST_API_URL", "")
    if (not storage_url) or ("your-db" in storage_url) or ("replace-with" in storage_url):
        warn("storage is not configured yet: set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in .env")
        warn("(or in Vercel) before using /api/report and /api/games on the real site")
    info("the Hello World page and /health need no storage")


def main():
    parser = argparse.ArgumentParser(description="Set up and check the Cerulean Game Logger v2.")
    parser.add_argument("--serve", action="store_true", help="Start the local site after the checks pass.")
    parser.add_argument("--port", type=int, default=3000, help="Port for --serve (default 3000).")
    parser.add_argument("--deploy", action="store_true", help="Deploy to Vercel after the checks pass (needs VERCEL_TOKEN).")
    args = parser.parse_args()

    total = 7
    line("Cerulean Game Logger v2 setup")

    # 1 ---------------------------------------------------------------- tools
    step(1, total, "Check Python, Node.js and npm")
    if sys.version_info < (3, 9):
        die(f"Python {sys.version.split()[0]} is too old", "Install Python 3.9 or newer.")
    ok(f"python {sys.version.split()[0]}")

    node = find_tool("node")
    if not node:
        die("Node.js is not installed", "Install Node.js 20 or newer from https://nodejs.org")
    node_version = run([node, "--version"]).stdout.strip()
    try:
        node_major = int(node_version.lstrip("v").split(".")[0])
    except ValueError:
        die(f"could not read the Node.js version: {node_version}")
    if node_major < 20:
        die(f"Node.js {node_version} is too old", "Install Node.js 20 or newer.")
    ok(f"node {node_version}")

    npm = find_tool("npm")
    if not npm:
        die("npm is not installed", "Install Node.js 20 or newer (npm comes with it).")
    npm_version = run([npm, "--version"]).stdout.strip()
    ok(f"npm {npm_version}")

    # 2 ---------------------------------------------------------------- files
    step(2, total, "Check the project files")
    required = [
        "package.json",
        "package-lock.json",
        "tsconfig.json",
        "vercel.json",
        ".env.example",
        "public/index.html",
        "api/index.ts",
        "api/health.ts",
        "api/games.ts",
        "api/report.ts",
        "scripts/local-server.cjs",
        "scripts/selfcheck.cjs",
    ]
    missing = [name for name in required if not os.path.exists(os.path.join(ROOT, name))]
    if missing:
        die("missing project files: " + ", ".join(missing))

    package = read_json("package.json")
    read_json("package-lock.json")
    read_json("tsconfig.json")
    vercel = read_json("vercel.json")
    if not isinstance(vercel, dict):
        die("vercel.json must be a JSON object")
    if "builds" in vercel:
        die(
            "vercel.json must not use the legacy builds property",
            "Legacy builds blocks static files, so / can return 404. Remove it.",
        )
    if vercel.get("outputDirectory") != "public":
        die("vercel.json must set outputDirectory to public")
    rewrites = vercel.get("rewrites")
    if not isinstance(rewrites, list) or not any(
        isinstance(item, dict) and item.get("source") == "/health" and item.get("destination") == "/api/health"
        for item in rewrites
    ):
        die("vercel.json must rewrite /health to /api/health")
    with open(os.path.join(ROOT, "public", "index.html"), "r", encoding="utf-8") as handle:
        page = handle.read()
    if "Hello World" not in page:
        die("public/index.html must contain Hello World")
    ok("all required files are present")
    ok(f"JSON files are valid (package {package.get('version', '?')})")
    ok("vercel.json serves public/index.html at / and the API in /api")

    # 3 --------------------------------------------------------- dependencies
    step(3, total, "Install npm dependencies")
    tsc_js = os.path.join(ROOT, "node_modules", "typescript", "bin", "tsc")
    if os.path.exists(tsc_js):
        ok("dependencies are already installed")
    else:
        info("running npm ci (this can take a minute)")
        install = run([npm, "ci", "--no-audit", "--no-fund"], check=False)
        if install.returncode != 0:
            details = "\n".join((install.stdout + "\n" + install.stderr).strip().splitlines()[-12:])
            die("npm ci failed", details or "Check your network connection and package-lock.json.")
        if not os.path.exists(tsc_js):
            die("TypeScript was not installed by npm ci")
        ok("dependencies installed")

    # 4 ---------------------------------------------------------- typecheck
    step(4, total, "Run the TypeScript typecheck")
    typecheck = run([npm, "run", "build"], check=False)
    if typecheck.returncode != 0:
        details = "\n".join((typecheck.stdout + "\n" + typecheck.stderr).strip().splitlines()[-15:])
        die("TypeScript typecheck failed", details or None)
    ok("npm run build (tsc --noEmit) passed")

    # 5 ---------------------------------------------------------------- .env
    step(5, total, "Prepare .env (secrets stay local)")
    ensure_env()

    # 6 ------------------------------------------------------- compile + test
    step(6, total, "Compile the API and run the self-check")
    if os.path.exists(BUILD_DIR):
        shutil.rmtree(BUILD_DIR)
    compile_cmd = [
        node,
        tsc_js,
        "--outDir",
        ".setup-build",
        "--module",
        "commonjs",
        "--moduleResolution",
        "node",
        "--target",
        "ES2022",
        "--esModuleInterop",
        "--skipLibCheck",
        "--noEmit",
        "false",
    ]
    compile_result = run(compile_cmd, check=False)
    if compile_result.returncode != 0:
        details = "\n".join((compile_result.stdout + "\n" + compile_result.stderr).strip().splitlines()[-15:])
        die("could not compile the API for the local check", details or None)
    if not os.path.exists(os.path.join(BUILD_DIR, "api", "index.js")):
        die("compiled api/index.js not found after the build")
    ok("API compiled to .setup-build")

    check_env = os.environ.copy()
    check_env["LOGGER_BUILD_DIR"] = BUILD_DIR
    selfcheck = run([node, os.path.join(ROOT, "scripts", "selfcheck.cjs")], env=check_env, check=False)
    output = (selfcheck.stdout or "").strip()
    if output:
        for output_line in output.splitlines():
            line(f"  {output_line}" if not output_line.startswith("  ") else output_line)
    if selfcheck.returncode != 0:
        details = "\n".join((selfcheck.stderr or "").strip().splitlines()[-10:])
        die("self-check failed", details or "See the FAIL lines above.")

    # 7 -------------------------------------------------------------- result
    step(7, total, "Result")
    ok("everything works")
    line("  The site root (/) shows: Hello World")
    line()

    if args.deploy:
        token = os.environ.get("VERCEL_TOKEN", "").strip()
        if not token:
            die("--deploy needs VERCEL_TOKEN", "Set VERCEL_TOKEN in your environment, then run setup again.")
        npx = find_tool("npx")
        if not npx:
            die("npx is not installed")
        info("deploying to Vercel (vercel deploy --prod)")
        deploy_env = os.environ.copy()
        deploy_env["VERCEL_TOKEN"] = token
        deploy = run([npx, "--yes", "vercel", "deploy", "--prod", "--yes"], env=deploy_env, check=False)
        if deploy.returncode != 0:
            die("Vercel deploy failed", "Run \"npx vercel deploy --prod\" by hand to see the full error.")
        ok("deployed. Open the deployment URL: / shows Hello World")
        return

    if args.serve:
        serve_env = os.environ.copy()
        serve_env["LOGGER_BUILD_DIR"] = BUILD_DIR
        serve_env["PORT"] = str(args.port)
        line(f"  Local site: http://localhost:{args.port}/  (press Ctrl+C to stop)")
        line()
        try:
            raise SystemExit(subprocess.call([node, os.path.join(ROOT, "scripts", "local-server.cjs")], cwd=ROOT, env=serve_env))
        except KeyboardInterrupt:
            line()
            line("  stopped")
        return

    line("  Next steps:")
    line("    Show it locally:  python3 setup.py --serve")
    line("    Then open:        http://localhost:3000/")
    line("    Deploy to Vercel: python3 setup.py --deploy   (needs VERCEL_TOKEN)")
    line("    On Vercel, open:  https://<your-project>.vercel.app/  ->  Hello World")
    line()


if __name__ == "__main__":
    main()
