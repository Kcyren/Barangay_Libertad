/**
 * The office tools, grouped. One list feeds both the Office dashboard and the
 * sidebar, so they always match, and each person only sees what their role allows.
 */
import { useAuth } from '../context/AuthContext';
import { useLang } from './i18n';

export type OfficeTool = { to: string; label: string; sub: string; icon: string };
export type OfficeGroup = { key: string; title: string; sub: string; icon: string; tools: OfficeTool[] };

export function useOfficeGroups(): OfficeGroup[] {
  const { hasRole, me } = useAuth();
  const { t } = useLang();
  const manages = (me?.managedOffices.length ?? 0) > 0;
  const brgy = hasRole('barangay_admin');
  const sup = hasRole('super_admin');
  const tool = (show: boolean, to: string, en: string, fil: string, subEn: string, subFil: string, icon: string): OfficeTool | false =>
    show && { to, label: t(en, fil), sub: t(subEn, subFil), icon };

  const groups: (Omit<OfficeGroup, 'tools'> & { tools: (OfficeTool | false)[] })[] = [
    {
      key: 'residents',
      icon: 'users',
      title: t('Residents and records', 'Residente at talaan'),
      sub: t('Who lives in the barangay, and their IDs', 'Sino ang nakatira sa barangay, at ang kanilang ID'),
      tools: [
        tool(brgy, '/admin/verifications', 'Verify residents', 'I-verify ang residente', 'Check new sign-ups', 'Suriin ang bagong nag-sign up', 'shield'),
        tool(brgy, '/admin/resident-ids', 'Resident IDs', 'Mga Resident ID', 'Approve, print and release', 'Aprubahan, i-print at ibigay', 'file'),
        tool(true, '/admin/population', 'Population', 'Populasyon', 'Counts and residents list', 'Bilang at listahan ng residente', 'chart'),
        tool(brgy, '/admin/users', 'Accounts', 'Mga account', 'Suspend or reinstate', 'I-suspend o ibalik', 'users'),
        tool(brgy, '/admin/households', 'Households', 'Mga sambahayan', 'Families and members', 'Pamilya at mga kasapi', 'home'),
        tool(brgy, '/admin/purok-leaders', 'Purok leaders', 'Mga lider ng purok', 'Leaders per purok', 'Lider sa bawat purok', 'users'),
        tool(brgy, '/admin/reverify', 'Address re-verification', 'Muling pag-verify ng tirahan', 'Proofs of address', 'Patunay ng tirahan', 'home'),
        tool(hasRole('barangay_admin', 'health_admin'), '/admin/pets', 'Pets', 'Mga alagang hayop', 'Registered pets and vaccines', 'Rehistradong hayop at bakuna', 'heart'),
      ],
    },
    {
      key: 'services',
      icon: 'file',
      title: t('Requests and services', 'Hiling at serbisyo'),
      sub: t('What residents ask the office for', 'Mga hinihiling ng residente sa opisina'),
      tools: [
        tool(manages, '/admin/requests', 'Document requests', 'Hiling na dokumento', 'Clearances, certificates', 'Clearance, sertipiko', 'file'),
        tool(manages, '/admin/resident-reports', 'Resident reports', 'Ulat ng residente', 'Concerns and complaints', 'Hinaing at reklamo', 'flag'),
        tool(true, '/admin/desk', 'Assisted desk', 'Assisted desk', 'Help walk-in residents', 'Tulungan ang mga walk-in', 'users'),
        tool(brgy, '/admin/request-types', 'Request types and fees', 'Uri ng hiling at bayad', 'What can be requested', 'Ano ang puwedeng hilingin', 'settings'),
        tool(brgy, '/admin/pickup-slots', 'Pickup slots', 'Oras ng pagkuha', 'Claiming schedule', 'Iskedyul ng pagkuha', 'grid'),
        tool(brgy, '/admin/feedback', 'Service feedback', 'Puna sa serbisyo', 'Ratings from residents', 'Marka mula sa residente', 'heart'),
      ],
    },
    {
      key: 'programs',
      icon: 'gift',
      title: t('Programs and money', 'Programa at pondo'),
      sub: t('Assistance, distributions and funds', 'Tulong, pamamahagi at pondo'),
      tools: [
        tool(manages, '/admin/distributions', 'Programs and distributions', 'Programa at pamamahagi', 'Relief and activities', 'Ayuda at aktibidad', 'gift'),
        tool(brgy, '/admin/programs', '4Ps and assistance programs', '4Ps at mga programang tulong', 'Beneficiary lists', 'Listahan ng benepisyaryo', 'gift'),
        tool(brgy, '/admin/funds', 'Payments and funds', 'Bayarin at pondo', 'Transparency board entries', 'Tala sa transparency board', 'chart'),
        tool(manages, '/admin/stats', 'Monthly summary', 'Buwanang buod', 'Numbers for reports', 'Bilang para sa ulat', 'chart'),
      ],
    },
    {
      key: 'posts',
      icon: 'news',
      title: t('Posts and messages', 'Post at mensahe'),
      sub: t('Talking with the community', 'Pakikipag-usap sa komunidad'),
      tools: [
        tool(manages, '/admin/posts/new', 'New post', 'Bagong post', 'Announcement or event', 'Anunsyo o event', 'news'),
        tool(manages, '/admin/posts', 'Posts', 'Mga post', 'Edit or remove posts', 'I-edit o alisin ang post', 'news'),
        tool(true, '/admin/inbox', 'Messages from residents', 'Mensahe ng residente', 'Reply to residents', 'Sagutin ang residente', 'inbox'),
        tool(manages, '/admin/community', 'Community tools', 'Gamit pangkomunidad', 'Polls, jobs, volunteers', 'Botohan, trabaho, boluntaryo', 'leaf'),
        tool(manages, '/admin/officials', 'Officials directory', 'Talaan ng opisyal', 'Who is in each office', 'Sino ang nasa bawat opisina', 'users'),
        tool(true, '/admin/reports', 'Flagged content', 'Inireport na nilalaman', 'Posts residents reported', 'Post na inireport ng residente', 'flag'),
      ],
    },
    {
      key: 'safety',
      icon: 'shield',
      title: t('Safety', 'Kaligtasan'),
      sub: t('Emergencies and protection', 'Emerhensiya at proteksyon'),
      tools: [
        tool(brgy, '/admin/alerts', 'Emergency alert', 'Babala sa emerhensiya', 'Warn everyone, start check-in', 'Babalaan ang lahat, simulan ang check-in', 'flag'),
        tool(!!me?.roles.includes('vawc_desk'), '/admin/protection', 'Confidential desk', 'Kumpidensyal na desk', 'VAWC and protection cases', 'Kaso ng VAWC at proteksyon', 'shield'),
      ],
    },
    {
      key: 'system',
      icon: 'settings',
      title: t('System', 'Sistema'),
      sub: t('For the System Administrator', 'Para sa System Administrator'),
      tools: [
        tool(sup, '/admin/team', 'Team and roles', 'Team at mga tungkulin', 'Who can do what', 'Sino ang puwedeng gumawa ng ano', 'users'),
        tool(sup, '/admin/settings', 'Barangay settings', 'Setting ng barangay', 'Name, address, officials', 'Pangalan, tirahan, opisyal', 'settings'),
        tool(sup, '/admin/features', 'Optional modules', 'Opsyonal na module', 'Turn features on or off', 'Buksan o isara ang feature', 'grid'),
        tool(sup, '/admin/audit', 'Audit log', 'Talaan ng aktibidad', 'Who did what, and when', 'Sino ang gumawa ng ano, at kailan', 'file'),
        tool(brgy, '/admin/exports', 'Backups', 'Backup', 'Download the records', 'I-download ang mga tala', 'inbox'),
      ],
    },
  ];
  return groups
    .map((g) => ({ ...g, tools: g.tools.filter((x): x is OfficeTool => !!x) }))
    .filter((g) => g.tools.length > 0);
}
