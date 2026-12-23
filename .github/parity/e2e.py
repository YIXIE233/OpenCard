"""Adapt only the Windows-specific test fixtures, never App.tsx or the packaged app."""
from pathlib import Path
from shutil import copyfile
from struct import unpack
import subprocess
import sys

target = sys.argv[1]
platform = 'macos' if target == 'macos' else 'linux-ci'
if target == 'macos':
    fonts = Path('/System/Library/Fonts')
    choices = [('STHeiti Light.ttc', 'STHeiti Medium.ttc'), ('Helvetica.ttc', 'Menlo.ttc')]
    regular, bold = next((fonts / a, fonts / b) for a, b in choices if (fonts / a).exists() and (fonts / b).exists())
else:
    fonts = Path('/usr/share/fonts/opentype/noto')
    regular, bold = fonts / 'NotoSansCJK-Regular.ttc', fonts / 'NotoSansCJK-Bold.ttc'
print('Physical font fixtures:', regular, bold, flush=True)
assert regular.exists() and bold.exists()
font = Path('src/bridge/ParityFontApp.tsx')
test = Path('Parity.e2e.test.tsx')
fixture = font.with_name('FontDiffE2eApp.tsx').read_text()
fixture = fixture.replace('C:/Windows/Fonts/msyh.ttc', str(regular)).replace('C:/Windows/Fonts/msyhbd.ttc', str(bold))
fixture = fixture.replace('face(bold, 1)', 'face(bold, 0)').replace('Microsoft YaHei', regular.stem)
fixture = fixture.replace("' · " + regular.stem + "', identity: after", "' · " + bold.stem + "', identity: after")
source = Path('App.e2e.test.tsx').read_text().replace('Windows desktop', platform)
source = source.replace('idle-0-0-backdrop-4-dxc-true', 'idle-0-0-headless')
source = source.replace('FontDiffE2eApp.tsx', font.name).replace('Microsoft YaHei', 'system font')
out = Path('evidence')
qa = Path('artifacts/qa')
qa.mkdir(parents=True, exist_ok=True)
try:
    font.write_text(fixture)
    test.write_text(source)
    copyfile(test, out / 'test-source.txt')
    copyfile(font, out / 'font-source.txt')
    result = subprocess.run(['nsh', 'test', '--target', target, str(test)])
finally:
    test.unlink(missing_ok=True)
    font.unlink(missing_ok=True)
    shots = set()
    for path in sorted(qa.glob('*.png')):
        number = path.name[:2]
        copyfile(path, out / f'ours-{platform}-{number}.png')
        width, height = unpack('>II', path.read_bytes()[16:24])
        print(path.name, width, height, path.stat().st_size)
        if (width, height) in [(1440, 900), (2880, 1800)] and path.stat().st_size > 10000:
            shots.add(int(number))
result.check_returncode()
assert shots == set(range(1, 11)), shots
