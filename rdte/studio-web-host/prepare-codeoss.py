#!/usr/bin/env python3
"""Configure a pinned MIT Code OSS build; never repackage the Microsoft test binary."""
import json
import pathlib
import sys

root = pathlib.Path(sys.argv[1]).resolve()
product = root / 'product.json'
data = json.loads(product.read_text())
assert data['licenseName'] == 'MIT' and data['nameShort'] == 'Code - OSS'
data.update(nameShort='Mod Studio', nameLong='OXCE Mod Studio', applicationName='oxce-mod-studio',
            dataFolderName='.oxce-mod-studio', builtInExtensions=[], webBuiltInExtensions=[],
            builtInExtensionsEnabledWithAutoUpdates=[], enableTelemetry=False, quality='stable')
for key in ['defaultChatAgent', 'trustedExtensionAuthAccess', 'extensionsGallery',
            'webviewContentExternalBaseUrlTemplate', 'voiceWsUrl']:
    data.pop(key, None)
product.write_text(json.dumps(data, indent=2) + '\n')

# Only declarative MIT language/theme extensions are needed in this distribution.
# Studio and YAML are added later from independently verified packages.
extensions = root / 'build/lib/extensions.ts'
source = extensions.read_text()
needle = '\t\t\t.filter(({ name }) => excludedExtensions.indexOf(name) === -1)'
assert source.count(needle) == 1
source = source.replace(needle, needle + "\n\t\t\t.filter(({ name }) => !forWeb || ['yaml', 'json', 'theme-defaults', 'theme-seti'].includes(name))")
extensions.write_text(source)

web = root / 'build/gulpfile.vscode.web.ts'
source = web.read_text()
needle = "\ttask.define('bundle-web-extension-media-build', () => extensions.buildExtensionMedia(false, '.build/web/extensions')),\n"
assert source.count(needle) == 1
web.write_text(source.replace(needle, ''))
print('Configured MIT Code OSS, four declarative built-ins, no marketplace downloads')
