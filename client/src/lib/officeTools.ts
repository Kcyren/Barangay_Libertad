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
        tool(brgy, '/admin/verifications', 'Verify residents', 'I-verify ang residente', 'Approve people who signed up online', 'Aprubahan ang nag-sign up online', 'shield'),
        tool(brgy, '/admin/resident-ids', 'Resident IDs', 'Mga Resident ID', 'Check ID applications, print and hand over IDs', 'Suriin ang aplikasyon, i-print at ibigay ang ID', 'file'),
        tool(true, '/admin/population', 'Population', 'Populasyon', 'How many live here; add or remove a person', 'Ilan ang nakatira; magdagdag o mag-alis ng tao', 'chart'),
        tool(brgy, '/admin/users', 'Accounts', 'Mga account', 'Online accounts; suspend one if misused', 'Mga online account; i-suspend kung inaabuso', 'users'),
        tool(brgy, '/admin/households', 'Households', 'Mga sambahayan', 'Group residents into families', 'Ipangkat ang residente sa pamilya', 'home'),
        tool(brgy, '/admin/purok-leaders', 'Purok leaders', 'Mga lider ng purok', 'Choose the leader of each purok', 'Pumili ng lider ng bawat purok', 'users'),
        tool(brgy, '/admin/reverify', 'Address re-verification', 'Muling pag-verify ng tirahan', 'Check proofs when someone changes address', 'Suriin ang patunay kapag lumipat ng tirahan', 'home'),
        tool(hasRole('barangay_admin', 'health_admin'), '/admin/pets', 'Pets', 'Mga alagang hayop', 'Dogs and cats and their rabies shots', 'Aso, pusa at ang kanilang bakuna sa rabies', 'heart'),
      ],
    },
    {
      key: 'services',
      icon: 'file',
      title: t('Requests and services', 'Hiling at serbisyo'),
      sub: t('What residents ask the office for', 'Mga hinihiling ng residente sa opisina'),
      tools: [
        tool(manages, '/admin/requests', 'Document requests', 'Hiling na dokumento', 'Approve clearances and certificates people asked for', 'Aprubahan ang hiniling na clearance at sertipiko', 'file'),
        tool(manages, '/admin/resident-reports', 'Resident reports', 'Ulat ng residente', 'Problems residents reported, like broken lights', 'Problemang inireport, gaya ng sirang ilaw', 'flag'),
        tool(true, '/admin/desk', 'Assisted desk', 'Assisted desk', 'File a request for someone at the hall', 'Gumawa ng hiling para sa nasa hall', 'users'),
        tool(brgy, '/admin/request-types', 'Request types and fees', 'Uri ng hiling at bayad', 'Set the papers people can ask for and their fees', 'Itakda ang puwedeng hilingin at ang bayad', 'settings'),
        tool(brgy, '/admin/pickup-slots', 'Pickup slots', 'Oras ng pagkuha', 'Days and times people can claim papers', 'Araw at oras ng pagkuha ng papeles', 'grid'),
        tool(brgy, '/admin/feedback', 'Service feedback', 'Puna sa serbisyo', 'What residents said about our service', 'Sinabi ng residente tungkol sa serbisyo', 'heart'),
        tool(hasRole('barangay_admin', 'health_admin'), '/admin/medicines', 'Medicine stock', 'Stock ng gamot', 'Health center medicines, requests and warnings', 'Gamot sa health center, hiling at babala', 'heart'),
      ],
    },
    {
      key: 'programs',
      icon: 'gift',
      title: t('Programs and money', 'Programa at pondo'),
      sub: t('Assistance, distributions and funds', 'Tulong, pamamahagi at pondo'),
      tools: [
        tool(manages, '/admin/distributions', 'Programs and distributions', 'Programa at pamamahagi', 'Relief goods, school supplies, sign-ups', 'Ayuda, gamit pang-eskwela, pagpaparehistro', 'gift'),
        tool(brgy, '/admin/programs', '4Ps and assistance programs', '4Ps at mga programang tulong', 'Lists of 4Ps and other aid beneficiaries', 'Listahan ng 4Ps at ibang benepisyaryo', 'gift'),
        tool(brgy, '/admin/funds', 'Payments and funds', 'Bayarin at pondo', 'Record money in and out for the public board', 'Itala ang pumasok at lumabas na pera', 'chart'),
        tool(manages, '/admin/stats', 'Monthly summary', 'Buwanang buod', 'Monthly numbers for your reports', 'Buwanang bilang para sa ulat', 'chart'),
      ],
    },
    {
      key: 'posts',
      icon: 'news',
      title: t('Posts and messages', 'Post at mensahe'),
      sub: t('Talking with the community', 'Pakikipag-usap sa komunidad'),
      tools: [
        tool(manages, '/admin/posts/new', 'New post', 'Bagong post', 'Write an announcement with pictures', 'Sumulat ng anunsyo na may larawan', 'news'),
        tool(manages, '/admin/posts', 'Posts', 'Mga post', 'Edit or remove what was posted', 'I-edit o alisin ang nai-post', 'news'),
        tool(true, '/admin/inbox', 'Messages from residents', 'Mensahe ng residente', 'Answer questions residents sent', 'Sagutin ang tanong ng residente', 'inbox'),
        tool(manages, '/admin/community', 'Community tools', 'Gamit pangkomunidad', 'Events, polls, jobs, volunteers, projects', 'Event, botohan, trabaho, boluntaryo, proyekto', 'leaf'),
        tool(manages, '/admin/officials', 'Officials directory', 'Talaan ng opisyal', 'Who works in each office', 'Sino ang nasa bawat opisina', 'users'),
        tool(true, '/admin/reports', 'Flagged content', 'Inireport na nilalaman', 'Posts or comments people said are wrong', 'Post o komentong inireport', 'flag'),
      ],
    },
    {
      key: 'safety',
      icon: 'shield',
      title: t('Safety', 'Kaligtasan'),
      sub: t('Emergencies and protection', 'Emerhensiya at proteksyon'),
      tools: [
        tool(brgy, '/admin/alerts', 'Emergency alert', 'Babala sa emerhensiya', 'Warn everyone about a typhoon, flood or fire', 'Babalaan ang lahat sa bagyo, baha o sunog', 'flag'),
        tool(!!me?.roles.includes('vawc_desk'), '/admin/protection', 'Confidential desk', 'Kumpidensyal na desk', 'Private VAWC and child protection cases', 'Pribadong kaso ng VAWC at proteksyon ng bata', 'shield'),
      ],
    },
    {
      key: 'system',
      icon: 'settings',
      title: t('System', 'Sistema'),
      sub: t('For the System Administrator', 'Para sa System Administrator'),
      tools: [
        tool(sup, '/admin/team', 'Team and roles', 'Team at mga tungkulin', 'Give office accounts their jobs', 'Bigyan ng tungkulin ang mga account', 'users'),
        tool(sup, '/admin/settings', 'Barangay settings', 'Setting ng barangay', 'Barangay name, address and officials', 'Pangalan, tirahan at opisyal ng barangay', 'settings'),
        tool(sup, '/admin/features', 'Optional modules', 'Opsyonal na module', 'Turn parts of the website on or off', 'Buksan o isara ang bahagi ng website', 'grid'),
        tool(sup, '/admin/audit', 'Audit log', 'Talaan ng aktibidad', 'See who did what, and when', 'Tingnan kung sino ang gumawa ng ano at kailan', 'file'),
        tool(brgy, '/admin/exports', 'Backups', 'Backup', 'Download a copy of all records', 'I-download ang kopya ng lahat ng tala', 'inbox'),
      ],
    },
  ];
  return groups
    .map((g) => ({ ...g, tools: g.tools.filter((x): x is OfficeTool => !!x) }))
    .filter((g) => g.tools.length > 0);
}
