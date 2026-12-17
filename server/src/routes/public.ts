import { Router } from 'express';
import { db, publicPhotoUrl } from '../supabase.js';
import { check } from '../lib/errors.js';
import { inTerm } from '../lib/terms.js';
import { featureFlags } from '../lib/features.js';

export const publicRouter = Router();

const PUBLIC_SETTINGS =
  'barangay_name, municipality, province, logo_url, punong_barangay_name, office_hotline, office_hours, min_signup_age, minor_signup_age, privacy_notice_version, community_rules_version, youth_min_age, youth_max_age, senior_age, hotlines';

/** Data every screen needs, including the sign-up form. */
publicRouter.get('/public/bootstrap', async (_req, res) => {
  const [settings, puroks, offices, feeds, programs] = await Promise.all([
    db.from('barangay_settings').select(PUBLIC_SETTINGS).eq('id', 1).single(),
    db.from('puroks').select('id, name').order('sort_order').order('name'),
    db.from('offices').select('id, name, slug, description, hotline, office_hours').order('sort_order'),
    db.from('feeds').select('id, name, slug, is_barangay_wide').order('sort_order'),
    // Program names only (never who is enrolled), for post audiences.
    db.from('assistance_programs').select('id, name, short_name').eq('is_active', true).order('name'),
  ]);
  res.json({ settings: check(settings), puroks: check(puroks), offices: check(offices), feeds: check(feeds), programs: check(programs), features: await featureFlags() });
});

/** Officials directory: current terms only, office contact details only. */
publicRouter.get('/officials', async (_req, res) => {
  const [offices, positions] = await Promise.all([
    db.from('offices').select('id, name, slug, description, hotline, office_hours').order('sort_order'),
    db
      .from('official_positions')
      .select('id, office_id, user_id, contact_enabled, display_name, position_title, committee, photo_path, sort_order, term_start, term_end')
      .order('sort_order')
      .order('display_name'),
  ]);
  type Position = {
    office_id: string;
    photo_path: string | null;
    term_start: string | null;
    term_end: string | null;
    [k: string]: unknown;
  };
  const list = (check(positions) as Position[]).filter((p) => inTerm(p));
  res.json({
    offices: (check(offices) as { id: string }[]).map((office) => ({
      ...office,
      officials: list
        .filter((p) => p.office_id === office.id)
        // The linked account stays hidden; only whether Contact is offered.
        .map(({ photo_path, office_id: _o, user_id, contact_enabled, ...rest }) => ({
          ...rest,
          photo_url: publicPhotoUrl(photo_path),
          can_contact: !!user_id && contact_enabled === true,
        })),
    })),
  });
});
