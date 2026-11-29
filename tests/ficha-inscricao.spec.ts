import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const iso = (yearsAgo: number) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - yearsAgo - 1); // safely past the birthday
  return d.toISOString().slice(0, 10);
};

async function fillPersonal(page: Page, birth: string) {
  await page.fill('[name=nome]', 'Maria João Silva');
  await page.fill('[name=nascimento]', birth);
  await page.fill('[name=nif]', '123456789');
  await page.fill('[name=cc]', '12345678');
  await page.fill('[name=cc_validade]', '2032-05-10');
  await page.fill('[name=morada]', 'Rua das Flores 1');
  await page.fill('[name=cp]', '7050-636');
  await page.fill('[name=localidade]', 'Cortiçadas de Lavre');
  await page.fill('[name=telefone]', '912345678');
  await page.fill('[name=email]', 'maria@example.com');
  await page.check('[name=rgpd]');
  await page.check('[name=estatutos]');
}

async function fillGuardian(page: Page, index: number) {
  const g = page.locator('.guardian-item').nth(index);
  await g.locator('[data-f=nome]').fill(`Encarregado ${index + 1}`);
  await g.locator('[data-f=parentesco]').fill('Mãe');
  await g.locator('[data-f=email]').fill(`ee${index}@example.com`);
  await g.locator('[data-f=telefone]').fill('933333333');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/ficha-inscricao');
});

test('removed fields are not present', async ({ page }) => {
  await expect(page.locator('[name=sexo]')).toHaveCount(0);
  await expect(page.locator('[name=obs]')).toHaveCount(0);
  await expect(page.locator('[name=cc_validade]')).toBeVisible();
});

test('adult: minor sections stay hidden', async ({ page }) => {
  await page.fill('[name=nascimento]', iso(30));
  await expect(page.locator('#minor-notice')).toBeHidden();
  await expect(page.locator('#guardian')).toBeHidden();
  await expect(page.locator('#minor-consents')).toBeHidden();
  await expect(page.locator('#adult-image')).toBeVisible();
});

test('minor: notice, guardian and consents appear', async ({ page }) => {
  await page.fill('[name=nascimento]', iso(10));
  await expect(page.locator('#minor-notice')).toBeVisible();
  await expect(page.locator('#guardian')).toBeVisible();
  await expect(page.locator('#minor-consents')).toBeVisible();
  await expect(page.locator('#adult-image')).toBeHidden();
  await expect(page.getByText('(A) Identificação do(s) Encarregado(s) de Educação')).toBeVisible();
  await expect(page.getByText('(B) Consentimentos')).toBeVisible();
});

test('turning 18 boundary: exactly 18 years ago is an adult', async ({ page }) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 18);
  await page.fill('[name=nascimento]', d.toISOString().slice(0, 10));
  await expect(page.locator('#guardian')).toBeHidden();
});

test('guardians can be added and removed', async ({ page }) => {
  await page.fill('[name=nascimento]', iso(8));
  const items = page.locator('.guardian-item');
  await expect(items).toHaveCount(1);
  await expect(items.first().locator('[data-remove]')).toBeHidden(); // cannot remove the last one
  await page.click('#add-guardian');
  await expect(items).toHaveCount(2);
  await expect(items.nth(1)).toContainText('Encarregado de Educação 2');
  await items.nth(1).locator('[data-remove]').click();
  await expect(items).toHaveCount(1);
});

test('invalid NIF shows a specific error and blocks the PDF', async ({ page }) => {
  await fillPersonal(page, iso(30));
  await page.fill('[name=nif]', '123');
  await page.click('button[type=submit]');
  await expect(page.locator('#form-error')).toContainText('NIF');
  await expect(page.locator('#done')).toBeHidden();
});

test('unticked mandatory consent blocks submission', async ({ page }) => {
  await fillPersonal(page, iso(30));
  await page.uncheck('[name=estatutos]');
  await page.click('button[type=submit]');
  await expect(page.locator('#form-error')).toBeVisible();
  await expect(page.locator('#done')).toBeHidden();
});

test('adult submission downloads a PDF', async ({ page }) => {
  await fillPersonal(page, iso(30));
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('button[type=submit]'),
  ]);
  expect(download.suggestedFilename()).toBe('ficha-socio-maria-joao-silva.pdf');
  const buf = await readFile(await download.path());
  expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.locator('#done')).toBeVisible();
  await expect(page.locator('#mailto')).toHaveAttribute('href', /^mailto:corticadasccalentejo@gmail\.com\?subject=/);
});

test('minor requires guardian data, then downloads a PDF', async ({ page }) => {
  await fillPersonal(page, iso(10));
  await page.click('button[type=submit]');
  await expect(page.locator('#form-error')).toBeVisible(); // guardian empty
  await expect(page.locator('#done')).toBeHidden();

  await fillGuardian(page, 0);
  await page.click('#add-guardian');
  await fillGuardian(page, 1);
  await page.check('[name=transporte]');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('button[type=submit]'),
  ]);
  const buf = await readFile(await download.path());
  expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.locator('#done')).toBeVisible();
});

test('"fill another" returns to the form', async ({ page }) => {
  await fillPersonal(page, iso(30));
  await Promise.all([page.waitForEvent('download'), page.click('button[type=submit]')]);
  await page.click('#redo');
  await expect(page.locator('#member-form')).toBeVisible();
  await expect(page.locator('#done')).toBeHidden();
});

test('home page CTA links to the form', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('a[href$="/ficha-inscricao"]').first()).toHaveText(/Torna-te sócio/);
});

const pageCount = (buf: Buffer) => (buf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length;

test('adult PDF is exactly one page and includes the fees', async ({ page }) => {
  await fillPersonal(page, iso(30));
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('button[type=submit]')]);
  const buf = await readFile(await download.path());
  expect(pageCount(buf)).toBe(1);
  const text = buf.toString('latin1');
  expect(text).toContain('Quota de S');
  expect(text).toContain('15,00');
  expect(text).not.toContain('Taxa de Seguro');
  expect(text).toContain('Quota de S');
});

test('minor with three guardians and long text is still one page', async ({ page }) => {
  await fillPersonal(page, iso(10));
  await page.fill('[name=morada]', 'Rua de um nome bastante comprido para forçar a quebra de linha na morada, número 123, 4.º esquerdo, Bairro das Laranjeiras');
  await fillGuardian(page, 0);
  await page.click('#add-guardian');
  await fillGuardian(page, 1);
  await page.click('#add-guardian');
  await fillGuardian(page, 2);
  await expect(page.locator('#add-guardian')).toBeDisabled(); // capped at three
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('button[type=submit]')]);
  const buf = await readFile(await download.path());
  expect(pageCount(buf)).toBe(1);
  expect(buf.toString('latin1')).toContain('Quota de S');
});
