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

# Upstream's optional AI welcome wizard asserts a default chat agent at module
# load, even when AI features and onboarding are disabled. Keep its service
# contract for the ordinary start page, without loading that wizard or creating
# a fictitious chat provider in this distribution.
onboarding = root / 'src/vs/workbench/contrib/welcomeOnboarding/browser/welcomeOnboarding.contribution.ts'
source = onboarding.read_text()
assert "import { OnboardingVariationA } from './onboardingVariationA.js';" in source
header = source[:source.index('*/') + 2]
onboarding.write_text(header + '''

import { Event } from '../../../../base/common/event.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IOnboardingService } from '../common/onboardingService.js';

// Mod Studio has no bundled chat provider or AI onboarding flow.
class DisabledOnboardingService implements IOnboardingService {
\tdeclare readonly _serviceBrand: undefined;
\treadonly onDidDismiss = Event.None;
\tshow(): void { }
}
registerSingleton(IOnboardingService, DisabledOnboardingService, InstantiationType.Delayed);
''')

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
