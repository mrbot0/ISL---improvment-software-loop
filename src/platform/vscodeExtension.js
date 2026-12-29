import fs from 'node:fs';
import path from 'node:path';
import { AGENTS_ROOT } from '../config.js';
import { zip } from './zip.js';

/**
 * The extension for Visual Studio Code, ready to be installed. ISL gives it out by itself: the version always goes with
 * the server it came from, and a company does not need the marketplace. It is made of the files of `editors/vscode` as
 * they are, with no library and nothing to build.
 */
const FROM = path.join(AGENTS_ROOT, 'editors/vscode');
const TYPES = { json: 'application/json', js: 'application/javascript', md: 'text/markdown', svg: 'image/svg+xml', txt: 'text/plain', vsixmanifest: 'text/xml' };
const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const under = (dir, rel = '') => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
  .flatMap((e) => (e.isDirectory() ? under(dir, `${rel}${e.name}/`) : [`${rel}${e.name}`]));

export function vscodeExtension() {
  const about = JSON.parse(fs.readFileSync(path.join(FROM, 'package.json'), 'utf8'));
  const words = JSON.parse(fs.readFileSync(path.join(FROM, 'package.nls.json'), 'utf8'));
  const said = (v) => xml(words[/^%(.+)%$/.exec(v)?.[1]] ?? v);
  const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(about.name)}" Version="${xml(about.version)}" Publisher="${xml(about.publisher)}" />
    <DisplayName>${said(about.displayName)}</DisplayName>
    <Description xml:space="preserve">${said(about.description)}</Description>
    <Categories>${xml(about.categories.join(','))}</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(about.engines.vscode)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="${xml(about.extensionKind.join(','))}" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="Italian" />
    </Properties>
    <License>extension/LICENSE.txt</License>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
  </Assets>
</PackageManifest>
`;
  const types = `<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${Object.entries(TYPES).map(([k, v]) => `<Default Extension=".${k}" ContentType="${v}"/>`).join('')}</Types>\n`;
  return {
    name: `${about.name}-${about.version}.vsix`,
    version: about.version,
    bytes: zip([
      { name: 'extension.vsixmanifest', data: manifest },
      { name: '[Content_Types].xml', data: types },
      { name: 'extension/LICENSE.txt', data: fs.readFileSync(path.join(AGENTS_ROOT, 'LICENSE')) },
      ...under(FROM).map((f) => ({ name: `extension/${f}`, data: fs.readFileSync(path.join(FROM, f)) })),
    ]),
  };
}
