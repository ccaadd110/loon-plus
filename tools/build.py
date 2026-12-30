"""在隔离目录构建插件、运行模拟测试并核对发布内容。"""
import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
RAW = "https://raw.githubusercontent.com/ccaadd110/loon-plus/main/Scripts/"
GBF_NAME = "GBF-SkyLeap-ZH.lpx"


def run(folder, *args):
    subprocess.run(args, cwd=folder, check=True)


def build_gbf(work):
    folder = work / "src" / "GBF"
    for flags in [(), ("--measure",), ("--measure", "--mobage"), ("--release",)]:
        run(folder, "node", "build-cache.mjs", *flags)
    run(folder, "node", "build-preview.mjs")
    tests = sorted(p.name for p in folder.glob("*.test.mjs"))
    run(folder, "node", "--test", *tests)
    output, = (folder / "trial").glob("*/" + GBF_NAME)
    shutil.copyfile(output, work / "Plugins" / GBF_NAME)


def build_bili(work):
    name = "Bilibili-Plus.lpx"
    template = (work / "src" / "Bilibili" / name).read_text("utf8")
    rule = (work / "Scripts" / "Bilibili-Plus-video.conf").read_text("utf8").strip()
    script = "Bilibili-Plus-video.js"
    local = f'script("{script}")'
    if rule.count(local) != 5:
        raise ValueError("请检查配套脚本文件名")
    version, = [line.split("=", 1)[1].strip() for line in template.splitlines() if line.startswith("#!version")]
    remote = rule.replace(local, f'script("{RAW}{script}?v={version}")')
    if template.count("@VIDEO_RULE@") != 1:
        raise ValueError("请检查脚本插入位置")
    result = template.replace("@VIDEO_RULE@", remote)
    (work / "Plugins" / name).write_text(result, encoding="utf8", newline="\n")


def prepare(work):
    for name in ("src", "tests", "Scripts"):
        shutil.copytree(ROOT / name, work / name, ignore=shutil.ignore_patterns("trial"))
    (work / "tools").mkdir()
    reader = Path("tools/read-gbf-entry.js")
    shutil.copyfile(ROOT / reader, work / reader)
    shutil.copyfile(ROOT / "bundle.py", work / "bundle.py")
    (work / "Plugins").mkdir()
    name = "Zhihu-Reader-Plus.lpx"
    shutil.copyfile(work / "src" / "Zhihu" / name, work / "Plugins" / name)
    build_bili(work)
    build_gbf(work)


def validate(work):
    jq = os.environ.get("JQ_BINARY_PATH", "jq")
    for test in ["test_plus.py", "test_catalog.py", "test_feed.py", "test_reader.py", "test_reader_groups.py"]:
        run(work, sys.executable, "-I", "-B", "-X", "utf8", "tests/" + test, jq)
    run(work, "node", "tests/test_video.cjs")
    run(work, "node", "tests/test_video_routes.cjs")
    run(work, sys.executable, "bundle.py")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    with TemporaryDirectory() as folder:
        work = Path(folder)
        prepare(work)
        validate(work)
        for plugin in (work / "Plugins").glob("*.lpx"):
            target = ROOT / "Plugins" / plugin.name
            if args.check and plugin.read_bytes() != target.read_bytes():
                raise ValueError(f"构建结果不一致 {plugin.name}")
            if not args.check:
                shutil.copyfile(plugin, target)
    if args.check:
        run(ROOT, sys.executable, "bundle.py", "--check")
    else:
        run(ROOT, sys.executable, "bundle.py")


if __name__ == "__main__":
    main()
