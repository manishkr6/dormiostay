import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LEGAL_DOCUMENTS,
  PRIVACY_VERSION,
  TERMS_VERSION,
  type LegalDocumentId,
} from '../../../../legal-content';
import { Providers } from '../../app/providers';
import { AppRoutes } from '../../app/router';

const PAGES: [LegalDocumentId, string, string][] = [
  ['terms', '/terms', 'Terms of Use'],
  ['privacy', '/privacy', 'Privacy Policy'],
  ['guidelines', '/guidelines', 'Community and Listing Guidelines'],
  ['verification', '/verification', 'How Verification Works'],
  ['faq', '/faq', 'Frequently Asked Questions'],
  ['contact', '/contact', 'Contact'],
  ['about', '/about', 'About DormioStay'],
];
const PATHS = PAGES.map(([, path]) => path);

async function open(path: string, heading: string | RegExp) {
  render(
    <Providers>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  await screen.findByRole('heading', { level: 1, name: heading });
}

const paths = (root: HTMLElement) =>
  within(root)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'));

beforeEach(() => {
  // A guest on a server with authentication disabled: the pages must not need an account.
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'x', fields: {} } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
});

describe('policy and help pages (T-44)', () => {
  it('covers every shared document', () => {
    expect(Object.keys(LEGAL_DOCUMENTS)).toEqual(PAGES.map(([id]) => id));
  });

  // The Web has its own About page: see MarketingPages.test.tsx.
  it.each(PAGES.filter(([id]) => id !== 'about'))(
    'shows %s at %s to a guest, marked as pending review',
    async (id, path, title) => {
      await open(path, title);
      const main = screen.getByRole('main');
      expect(within(main).getByRole('note')).toHaveTextContent(/pending legal review/i);
      for (const section of LEGAL_DOCUMENTS[id].sections) {
        expect(
          within(main).getByRole('heading', { level: 2, name: section.heading }),
        ).toBeVisible();
        for (const text of [...(section.paragraphs ?? []), ...(section.bullets ?? [])])
          expect(within(main).getByText(text)).toBeVisible();
      }
      expect(document.title).toBe(`${title} | DormioStay`);
      expect(paths(screen.getByRole('contentinfo'))).toEqual(expect.arrayContaining(PATHS));
    },
  );

  it('shows the version that signup records', async () => {
    await open('/terms', 'Terms of Use');
    expect(screen.getByText(`Version ${TERMS_VERSION}`)).toBeVisible();
    expect(LEGAL_DOCUMENTS.privacy.version).toBe(PRIVACY_VERSION);
  });

  it('says what Verified means and that it cannot be purchased', async () => {
    await open('/verification', 'How Verification Works');
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent(
      'Verified means that a DormioStay administrator has approved the owner as a host, has approved the listing, and has then chosen to award the badge',
    );
    expect(main).toHaveTextContent('The Verified badge cannot be purchased.');
  });

  it('shows the contact address as text and as a mail link', async () => {
    await open('/contact', 'Contact');
    const link = within(screen.getByRole('main')).getByRole('link', {
      name: 'dormiostay@gmail.com',
    });
    expect(link).toHaveAttribute('href', 'mailto:dormiostay@gmail.com');
  });

  it('names every cookie and storage key that the website uses', async () => {
    await open('/privacy', 'Privacy Policy');
    const main = screen.getByRole('main');
    for (const name of [
      'dormiostay_session',
      'dormiostay_csrf_anon',
      'dormiostay_admin_challenge',
      'dormiostay_property_view',
      'dormiostay_welcome_seen',
      'dormiostay:t21:step',
    ])
      expect(main).toHaveTextContent(name);
  });

  it('says where the position goes when an owner uses it', async () => {
    await open('/privacy', 'Privacy Policy');
    const main = screen.getByRole('main');
    // The whole sentence, and what precedes it: no condition may be put in front of it again.
    expect(main).toHaveTextContent(
      'the browser asks for permission first. The owner’s coordinates are sent through our server to Geoapify, which looks up the nearest address.',
    );
    expect(main).toHaveTextContent(
      'We do not write the coordinates or the address to our application logs.',
    );
  });

  it.each([
    ['/welcome', /find your/i],
    ['/showcase', /./],
  ])('links to every page from the footer of %s', async (path, heading) => {
    await open(path, heading);
    expect(paths(screen.getByRole('contentinfo'))).toEqual(expect.arrayContaining(PATHS));
  });
});
