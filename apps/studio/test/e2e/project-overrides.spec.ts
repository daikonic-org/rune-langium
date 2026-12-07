// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Pradeep Mouli
import { test } from '../helpers/studio-test.js';
import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import { parseBuildConfig } from '@rune-langium/project-config';
import { serveCuratedDeclarations, servePinnedReferenceProject } from '../helpers/curated-declaration-server.js';
import { typeNavigationButton, typeSelectionCheckbox } from '../helpers/type-navigation.js';
import { dismissLocalTransportNotices } from '../helpers/expression-workspace.js';
import { projectBackingFiles as projectFiles, seedProjectBackingFiles } from '../helpers/project-backing.js';

const source = `namespace example.functions
func Compute:
 inputs: amount number (1..1)
 output: result number (1..1)
 set result: amount + 1
func Caller:
 inputs: amount number (1..1)
 output: result number (1..1)
 set result: Compute(amount)
`;
async function executeCaller(page: Page, expected: string) {
  await page.getByTestId('rail-prototype').click();
  await page.getByRole('button', { name: /^Choose a function/ }).click();
  await page.getByRole('option', { name: /Caller.*example.functions/ }).click();
  const amount = page.getByRole('spinbutton', { name: 'Amount', exact: true });
  await expect(amount).toBeVisible({ timeout: 20000 });
  await amount.fill('10');
  await amount.press('Tab');
  const execute = page.getByRole('button', { name: 'Execute', exact: true });
  await expect(execute).toBeEnabled({ timeout: 20000 });
  await execute.click();
  await expect(page.getByRole('region', { name: 'result output' })).toContainText(expected);
}

test('managed Modify persists one map and drives curated caller execution and real worker export', async ({
  page,
  context
}, info) => {
  test.setTimeout(120000);
  const runtimeErrors: string[] = [];
  page.on('pageerror', (error) => runtimeErrors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('ComputedScopes')) runtimeErrors.push(message.text());
    if (message.type() === 'error' && /\b(?:TypeError|ReferenceError)\b/.test(message.text()))
      runtimeErrors.push(message.text());
  });
  await page.setViewportSize({ width: 1461, height: 988 });
  await serveCuratedDeclarations(context, [['functions', source]]);
  const { lock, references } = await servePinnedReferenceProject(context, { cdm: source });
  let legacyExports = 0;
  await context.route('**/api/codegen', async (route) => {
    legacyExports++;
    await route.fulfill({ status: 500, body: 'Managed exports must use the captured project worker.' });
  });
  await page.goto('./');
  await page.locator('input[type="file"][accept=".rosetta"]').setInputFiles({
    name: 'seed.rosetta',
    mimeType: 'text/plain',
    buffer: Buffer.from('namespace scratch\ntype Seed:\n value string (0..1)\n')
  });
  await expect(page.getByTestId('explore-workbench')).toBeVisible();
  await seedProjectBackingFiles(page, {
    'rune-config.yml': 'model: {name: Demo}',
    'build-config.yml': JSON.stringify({
      schemaVersion: 1,
      sources: ['**/*.rosetta'],
      references
    }),
    'build-config.lock.json': JSON.stringify(lock)
  });
  await expect(page.getByTestId('explore-workbench')).toBeVisible({ timeout: 20000 });
  await executeCaller(page, '11');
  await page.getByTestId('rail-explore').click();
  await page.getByTestId('namespace-search').fill('Compute');
  await typeNavigationButton(page, 'example.functions.Compute', 'RosettaFunction').click();
  const inspector = page.getByRole('button', { name: 'Inspector', exact: true });
  if ((await inspector.getAttribute('aria-pressed')) !== 'true') await inspector.click({ timeout: 5000 });
  const title = page.locator('[data-pane="inspector"] [data-slot="type-header"]');
  const readonlyImplementation = page.locator('[data-pane="inspector"]').getByRole('region', {
    name: 'Function implementation'
  });
  await expect(readonlyImplementation.locator('.cm-content')).toBeVisible();
  const showInspectorExpression = readonlyImplementation.getByRole('button', { name: 'Show expression editor' });
  await showInspectorExpression.click();
  await expect(readonlyImplementation.getByTestId('inline-expression-builder')).toBeVisible();
  await expect(readonlyImplementation.locator('.cm-content')).toBeHidden();
  await readonlyImplementation.getByRole('button', { name: 'Open in Compose' }).click();
  const composer = page.getByTestId('function-composer');
  const composeImplementation = composer.getByRole('region', { name: 'Function implementation' });
  await expect(composeImplementation.locator('.cm-content')).toBeVisible();
  await expect(composeImplementation.locator('.cm-content')).toHaveAttribute('aria-readonly', 'true');
  const showComposeExpression = composeImplementation.getByRole('button', { name: 'Show expression editor' });
  await showComposeExpression.click();
  const expression = composeImplementation.getByTestId('inline-expression-builder');
  await expect(expression).toBeVisible();
  await expect(expression).toContainText('amount');
  await expect(composeImplementation.getByRole('button', { name: /^Remove / })).toHaveCount(0);
  await composeImplementation.getByRole('button', { name: 'Hide expression editor' }).click();
  await expect(composeImplementation.locator('.cm-content')).toBeVisible();
  await page.getByTestId('rail-explore').click();
  await title.getByRole('button', { name: 'Modify local copy' }).click();
  const dialog = page.getByRole('dialog', { name: 'Modify Compute', exact: true });
  await expect(dialog.getByLabel('Local namespace')).toHaveValue('example.functions');
  await expect(dialog.getByLabel('Local namespace')).toHaveAttribute('readonly');
  await dialog.getByRole('button', { name: 'Create local copy', exact: true }).click();
  await expect(dialog).not.toBeVisible({ timeout: 30000 });
  const editor = readonlyImplementation.getByTestId('implementation-editor').locator('.cm-content');
  await expect(title.getByText('example.functions', { exact: true })).toBeVisible();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await expect(title.getByText('Reference Only', { exact: true })).toHaveCount(0);
  await editor.click();
  await editor.press('ControlOrMeta+A');
  await page.keyboard.insertText('set result: amount + 2');
  await editor.press('Tab');
  await expect(page.locator('[data-pane=source] .cm-content')).toContainText('set result: amount + 2');
  await expect
    .poll(async () => Object.values(await projectFiles(page)).some((text) => text.includes('set result: amount + 2')))
    .toBe(true);
  await executeCaller(page, '12');
  const saved = await projectFiles(page);
  expect(
    parseBuildConfig({ path: 'build-config.yml', text: saved['build-config.yml']! }).value?.overrides
  ).toHaveLength(1);
  // Another declaration in the same namespace stays read-only until it is explicitly overridden.
  await page.getByTestId('rail-explore').click();
  await page.getByTestId('namespace-search').fill('Caller');
  await typeNavigationButton(page, 'example.functions.Caller', 'RosettaFunction').click();
  await expect(title.getByText('Reference Only', { exact: true })).toBeVisible();
  await title.getByRole('button', { name: 'Modify local copy' }).click();
  const callerDialog = page.getByRole('dialog', { name: 'Modify Caller', exact: true });
  await callerDialog.getByRole('button', { name: 'Create local copy', exact: true }).click();
  await expect(callerDialog).not.toBeVisible({ timeout: 30000 });
  await page.getByTestId('namespace-search').fill('Compute');
  await typeNavigationButton(page, 'example.functions.Compute', 'RosettaFunction').click();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await editor.click();
  await editor.press('ControlOrMeta+A');
  await page.keyboard.insertText('set result: amount + 3');
  await editor.press('Tab');
  await expect
    .poll(async () => Object.values(await projectFiles(page)).some((text) => text.includes('set result: amount + 3')))
    .toBe(true);
  const multiple = Object.values(await projectFiles(page)).filter((text) =>
    text.startsWith('override namespace example.functions')
  );
  expect(multiple).toHaveLength(2);
  expect(multiple.find((text) => text.includes('func Caller:'))).toContain('set result: Compute(amount)');
  await executeCaller(page, '13');
  expect(Object.values(saved).filter((text) => text.startsWith('override namespace example.functions'))).toHaveLength(
    1
  );
  await page.getByTestId('rail-explore').click();
  await page.getByTestId('namespace-search').fill('Compute');
  await typeNavigationButton(page, 'example.functions.Compute', 'RosettaFunction').click();
  await expect(title.getByRole('button', { name: 'Modify local copy' })).toHaveCount(0);
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  expect(
    parseBuildConfig({ path: 'build-config.yml', text: (await projectFiles(page))['build-config.yml']! }).value
      ?.overrides
  ).toHaveLength(2);
  await page.getByTestId('rail-export').click();
  await typeSelectionCheckbox(
    page.getByTestId('export-perspective'),
    'example.functions.Caller',
    'RosettaFunction'
  ).click();
  await page.getByRole('button', { name: 'Generate target', exact: true }).click();
  await expect(page.getByTestId('export-artifact-preview')).toBeVisible({ timeout: 30000 });
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download export', exact: true }).click();
  const download = await downloadEvent;
  const destination = info.outputPath('effective-project.zip');
  await download.saveAs(destination);
  const zip = await JSZip.loadAsync(await readFile(destination));
  const manifest = JSON.parse(await zip.file('.rune/export.json')!.async('string'));
  expect(manifest.projectReceipt.revision).toMatch(/^[a-f0-9]{64}$/);
  expect(manifest.resolvedCohorts.cdm).toBe(lock.references.cdm!.cohort);
  expect(manifest.resolvedSelection.included).toContainEqual({
    namespace: 'example.functions',
    name: 'Compute',
    kind: 'RosettaFunction'
  });
  const code = (
    await Promise.all(
      manifest.files
        .filter((file: { kind: string }) => file.kind === 'text')
        .map((file: { path: string }) => zip.file(file.path)!.async('string'))
    )
  ).join('\n');
  expect(code).toMatch(/amount\s*\+\s*3/);
  expect(code).not.toMatch(/amount\s*\+\s*1/);
  expect(legacyExports).toBe(0);
  await page.reload();
  await executeCaller(page, '13');
  await dismissLocalTransportNotices(page);
  expect(
    (await new AxeBuilder({ page }).include('[data-testid="prototype-perspective"]').analyze()).violations
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath('managed-project-caller.png') });
  expect(runtimeErrors).toEqual([]);
});
