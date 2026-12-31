"""将三个插件原样打包，供 iCloud 本地插件目录使用。"""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
NAMES = ("Bilibili-Plus.lpx", "Zhihu-Reader-Plus.lpx", "GBF-SkyLeap-ZH.lpx")
BUNDLE = ROOT / "Loon-Plus-Plugins.zip"


def read_plugins():
    plugins = {name: (ROOT / "Plugins" / name).read_bytes() for name in NAMES}
    for name, data in plugins.items():
        text = data.decode("utf-8").lower()
        if not all(key in text for key in ("#!name", "#!version", "[rewrite]", "[mitm]")):
            raise ValueError(f"插件头或规则不完整：{name}")
    scripts = ROOT / "Scripts"
    rule = (scripts / "Bilibili-Plus-video.conf").read_text("utf-8")
    script = scripts / "Bilibili-Plus-video.js"
    if rule.count(f'script("{script.name}")') != 5 or not script.read_bytes():
        raise ValueError("B 站配套文件缺失或规则引用不匹配")
    gate = scripts / "GBF-Plus-wifi.js"
    gbf = plugins["GBF-SkyLeap-ZH.lpx"].decode("utf-8")
    version, = [line.split("=", 1)[1].strip() for line in gbf.splitlines() if line.startswith("#!version")]
    if gbf.count(f'/Scripts/{gate.name}?v={version}")') != 1 or not gate.read_bytes():
        raise ValueError("请检查 GBF 的 Wi-Fi 许可脚本和版本")
    entry = scripts / "GBF-Plus-entry.js"
    if gbf.count(f'/Scripts/{entry.name}?v={version}")') != 1 or not entry.read_bytes():
        raise ValueError("请检查 GBF 的本机诊断脚本和版本")
    startup = scripts / "GBF-Plus-static.js"
    if gbf.count(f'/Scripts/{startup.name}?v={version}")') != 2 or not startup.read_bytes():
        raise ValueError("请检查 GBF 的启动缓存脚本和版本")
    return plugins


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="只检查现有压缩包")
    args = parser.parse_args()
    plugins = read_plugins()
    if not args.check:
        with ZipFile(BUNDLE, "w") as archive:
            for name, data in plugins.items():
                archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
    with ZipFile(BUNDLE) as archive:
        if sorted(archive.namelist()) != sorted(NAMES):
            raise ValueError("压缩包中的文件名或数量不符合预期")
        for name, data in plugins.items():
            if archive.read(name) != data:
                raise ValueError(f"压缩包内版本不一致：{name}")
    print("PASS: 3 plugins, 5 companion files, archive verified")


if __name__ == "__main__":
    main()
