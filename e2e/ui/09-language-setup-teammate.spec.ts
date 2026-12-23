// SETUP-091, SETUP-092 and PEOPLE-049: a teammate's change arrives while
// someone types or has just looked at the new role page. What they typed and
// what they picked stays theirs (docs/ui-test-suite/09-language-setup.md,
// docs/ui-test-suite/10-people-and-roles.md).
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { clientAs, send } from './fixture';
import { alphaMembers, inviteRole, quietReloads } from './people-helpers';
import { addBareLanguage, closeSheet, expectOnScreen, languagePage, openAsIn, orgHome } from './setup-helpers';
import { back, button, byId, expect, field, openAs, syncNow, test, text, useWorld, type UiWorld } from './support';

const world = useWorld();

test.beforeEach(async ({ page }) => { await quietReloads(page); });

/** A change to the organization, sent from another device (an admin's, as only an admin may make every one of these). */
async function teammate(w: UiWorld, type: string, payload: Record<string, unknown>): Promise<void> {
  const org = await clientAs(w, 'ADMIN', 'org');
  await org.appendMany([{ id: randomUUID(), type, payload }] as never);
  await send(org as never, `a teammate's ${type}`);
}

/** The new role page, opened and left with nothing made, while a teammate makes a role of their own. */
async function leaveNewRoleWhileATeammateMakes(page: Page, w: UiWorld, name: string): Promise<void> {
  await text(page, 'Something else: make a new role').click();
  await expect(field(page, 'What is it called?')).toBeVisible();
  await teammate(w, 'v1.RoleDefined', { roleId: `role-${randomUUID()}`, name, privileges: ['view_status'] });
  await syncNow(page);
  await back(page).click();
}

test('SETUP-091 A teammate renames while the rename sheet is open: what was typed stays', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await byId(page, 'org-rename').click();
  await field(page, 'Its name').fill('My own name for us');
  await teammate(w, 'v1.OrgRenamed', { name: `${w.orgName} East` });
  await syncNow(page);
  await expect(text(page, `${w.orgName} East`).first()).toBeAttached();
  await expect(field(page, 'Its name')).toHaveValue('My own name for us');
  // Opened again, it starts from the name the organization has now.
  await closeSheet(page);
  await byId(page, 'org-rename').click();
  await expect(field(page, 'Its name')).toHaveValue(`${w.orgName} East`);
  await closeSheet(page);
  await teammate(w, 'v1.OrgRenamed', { name: w.orgName });
  await syncNow(page);

  await languagePage(page, w, 'Bravo');
  await byId(page, 'title-rename').click();
  await field(page, 'Its name').fill('Bravo of the hills');
  await teammate(w, 'v1.LanguageRenamed', { languageId: w.languages.B.languageId, name: 'Bravo North' });
  await syncNow(page);
  await expect(text(page, 'Bravo North').first()).toBeAttached();
  await expect(field(page, 'Its name')).toHaveValue('Bravo of the hills');
  await closeSheet(page);
});

test('SETUP-092 Get ready: a role that a teammate makes is not picked for you', async ({ page }) => {
  const w = world();
  const november = await addBareLanguage(w, 'November', 'nov');
  await openAsIn(page, w, 'ADMIN', november);
  await languagePage(page, w, 'November');
  await text(page, 'Invite your translators').click();
  await expectOnScreen(page, '4 of 4', 'Translate');
  await text(page, 'Check').click();
  await leaveNewRoleWhileATeammateMakes(page, w, 'Theirs at question 4');
  await expectOnScreen(page, '4 of 4');
  const pressed = (name: string) => page.getByRole('button', { name, exact: true }).locator('visible=true').first();
  await expect(pressed('Check')).toHaveAttribute('aria-pressed', 'true');
});

test('PEOPLE-049 Invite someone: a role that a teammate makes is not picked for you', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await alphaMembers(page, w);
  await button(page, 'Invite').click();
  await inviteRole(page, 'Checkers');
  await leaveNewRoleWhileATeammateMakes(page, w, 'Theirs on Invite');
  const tile = (title: string) => page.getByTestId(`invite-role-${title}`).locator('visible=true').first();
  await expect(tile('Checkers')).toHaveAttribute('aria-checked', 'true');
  // The teammate's role is offered, for the person to pick.
  await text(page, /^Other roles · \d+$/).click();
  await expect(tile('Theirs on Invite')).toHaveAttribute('aria-checked', 'false');
});
