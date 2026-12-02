import { test, expect } from '@playwright/test';
import sharp from 'sharp';

// Open Graph: la vista previa de un link compartido (WhatsApp, Facebook, X,
// LinkedIn) es hoy el principal canal de distribución del portal. Estas reglas
// no son cosméticas: un og:image en SVG no se renderiza y sale el link sin
// imagen, y unas dimensiones falsas hacen que la red recorte la foto.

function metas(page: import('@playwright/test').Page, selector: string) {
  return page.$$eval(selector, (els) => els.map((el) => el.getAttribute('content') ?? ''));
}

// Lee dimensiones reales para comprobar la imagen pública servida por el sitio.
async function imageSize(url: string): Promise<{ width: number; height: number }> {
  const res = await fetch(url);
  expect(res.ok).toBe(true);
  expect(res.headers.get('content-type')).toContain('image/jpeg');
  const buf = Buffer.from(await res.arrayBuffer());
  const metadata = await sharp(buf).metadata();
  return { width: metadata.width ?? 0, height: metadata.height ?? 0 };
}

test.describe('Open Graph', () => {
  test('canonicals, schema y robots usan el dominio Vercel', async ({ page, request }) => {
    const host = 'https://clasificadoslasflores.vercel.app';

    for (const route of ['/', '/planes/', '/directorio/', '/categoria/servicios/']) {
      await page.goto(route);
      const canonical = await page.getAttribute('link[rel="canonical"]', 'href');
      const ogUrl = await metas(page, 'meta[property="og:url"]');
      expect(canonical?.startsWith(`${host}/`)).toBe(true);
      expect(ogUrl).toEqual([canonical]);
    }

    await page.goto('/');
    const schemas = (await page.locator('script[type="application/ld+json"]').allTextContents()).join('');
    expect(schemas).toContain(host);
    expect(schemas).not.toContain('.com.ar');

    const sitemapResponse = await request.get('/sitemap.xml');
    expect(sitemapResponse.ok()).toBe(true);
    const sitemap = await sitemapResponse.text();
    expect(sitemap).toContain(`<loc>${host}/</loc>`);
    expect(sitemap).not.toContain('.com.ar');

    const robotsResponse = await request.get('/robots.txt');
    expect(robotsResponse.ok()).toBe(true);
    expect(await robotsResponse.text()).toContain(`Sitemap: ${host}/sitemap.xml`);
  });

  test('la home anuncia la imagen del hero con dimensiones reales', async ({ page, baseURL }) => {
    await page.goto('/');

    const ogImage = await metas(page, 'meta[property="og:image"]');
    const twitterImage = await metas(page, 'meta[name="twitter:image"]');
    const twitterCard = await metas(page, 'meta[name="twitter:card"]');
    const secureImage = await metas(page, 'meta[property="og:image:secure_url"]');
    const ogType = await metas(page, 'meta[property="og:image:type"]');
    const width = await metas(page, 'meta[property="og:image:width"]');
    const height = await metas(page, 'meta[property="og:image:height"]');

    expect(ogImage).toEqual(['https://clasificadoslasflores.vercel.app/og-hero.jpg']);
    expect(twitterImage).toEqual(ogImage);
    expect(secureImage).toEqual(ogImage);
    expect(twitterCard).toEqual(['summary_large_image']);
    expect(ogType).toEqual(['image/jpeg']);
    expect(width).toEqual(['1200']);
    expect(height).toEqual(['630']);

    // Las dimensiones declaradas tienen que coincidir con el archivo servido,
    // si no las redes recortan mal la vista previa.
    const real = await imageSize(new URL('/og-hero.jpg', baseURL).toString());
    expect(real).toEqual({ width: 1200, height: 630 });
    expect(ogImage[0]).not.toMatch(/\.svg$/i);
  });

  test('la ficha de un comercio no comparte un SVG', async ({ page }) => {
    await page.goto('/comercio/ficha-gratis-muestra');

    const ogImage = await metas(page, 'meta[property="og:image"]');
    expect(ogImage).toHaveLength(1);
    // El placeholder de la ficha es .svg: cae al cover en vez de romperse.
    expect(ogImage[0]).toBe('https://clasificadoslasflores.vercel.app/og-hero.jpg');
    expect(ogImage[0]).not.toMatch(/\.svg$/i);

    // La ficha es contenido fechado y así se declara.
    await expect(page.locator('meta[property="article:published_time"]')).toHaveAttribute(
      'content',
      '2026-08-30',
    );

    // Alt descriptivo, no el título genérico.
    const alt = await metas(page, 'meta[property="og:image:alt"]');
    expect(alt[0]).toMatch(/Foto de Tu Comercio Acá/);
  });

  test('la ficha declara dimensiones solo cuando las conoce', async ({ page }) => {
    await page.goto('/comercio/ficha-gratis-muestra');

    // El hero declarado desde public/ trae su tamaño; si el día de mañana una
    // ficha use una foto 4:3, width/height deben salir de esa foto y no 1200x630.
    const width = await metas(page, 'meta[property="og:image:width"]');
    const height = await metas(page, 'meta[property="og:image:height"]');
    expect(width).toEqual(['1200']);
    expect(height).toEqual(['630']);
  });

  test('título y descripción OG coinciden con el SEO visible', async ({ page }) => {
    await page.goto('/planes');

    const title = await page.title();
    const ogTitle = await metas(page, 'meta[property="og:title"]');
    const desc = await page.getAttribute('meta[name="description"]', 'content');
    const ogDesc = await metas(page, 'meta[property="og:description"]');

    expect(ogTitle[0]).toBe(title);
    expect(ogDesc[0]).toBe(desc);

    // Canonical absoluta y OG:url iguales: nunca dos URLs canónicas.
    const canonical = await page.getAttribute('link[rel="canonical"]', 'href');
    const ogUrl = await metas(page, 'meta[property="og:url"]');
    expect(ogUrl[0]).toBe(canonical);
    expect(ogUrl[0]).toBe('https://clasificadoslasflores.vercel.app/planes/');
  });
});
