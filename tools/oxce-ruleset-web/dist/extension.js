// Schema contributor adapted from OpenXcom/vscode-ruleset (MIT).
const vscode = require('vscode');

async function activate(context) {
  const extension = vscode.extensions.getExtension('redhat.vscode-yaml');
  if (!extension) throw new Error('Red Hat YAML is required.');
  const yaml = await extension.activate();
  const schema = vscode.Uri.joinPath(context.extensionUri, 'schemas', 'oxce', 'ruleset.json').toString();
  yaml.registerContributor('oxce-ruleset-web', resource => {
    const mappings = vscode.workspace.getConfiguration('yaml').get('schemas') || {};
    if (Object.keys(mappings).some(key => key.replace(/\\/g, '/').endsWith('oxce-schemas/oxce/ruleset.json'))) return '';
    let path;
    try { path = vscode.Uri.parse(resource).path; } catch { path = resource; }
    return path.toLowerCase().endsWith('.rul') ? schema : '';
  }, () => '');
}
exports.activate = activate;
