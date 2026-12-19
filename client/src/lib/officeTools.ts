/**
 * The office tools, grouped. One list feeds both the Office dashboard and the
 * sidebar, so they always match, and each person only sees what their role allows.
 * Names are short and plain; every word has an English and a Filipino version.
 */
import { useAuth } from '../context/AuthContext';
import { useLang } from './i18n';

export type OfficeTool = { to: string; label: string; sub: string; icon: string };
export type OfficeGroup = { key: string; title: string; sub: string; icon: string; tools: OfficeTool[] };

export function useOfficeGroups(): OfficeGroup[] {
  const { hasRole, me } = useAuth();
  const { t } = useLang();
  const manages = (me?.managedOffices.length ?? 0) > 0;
  const records = hasRole('barangay_admin', 'secretary');
  const money = hasRole('barangay_admin', 'treasurer');
  const health = hasRole('barangay_admin', 'health_admin');
  const sup = hasRole('super_admin');
  const tool = (show: boolean, to: string, en: string, fil: string, subEn: string, subFil: string, icon: string): OfficeTool | false =>
    show && { to, label: t(en, fil), sub: t(subEn, subFil), icon };

  const groups: (Omit<OfficeGroup, 'tools'> & { tools: (OfficeTool | false)[] })[] = [
    {
      key: 'residents',
      icon: 'users',
      title: t('Residents', 'Mga residente'),
      sub: t('People who live in the barangay, and their IDs', 'Mga nakatira sa barangay, at ang kanilang ID'),
      tools: [
        tool(records, '/admin/verifications', 'New sign-ups', 'Bagong nag-sign up', 'Approve or decline people who signed up online', 'Aprubahan o tanggihan ang nag-sign up online', 'shield'),
        tool(records, '/admin/resident-ids', 'Resident IDs', 'Mga Resident ID', 'Check applications, print and hand over IDs', 'Suriin ang aplikasyon, i-print at ibigay ang ID', 'file'),
        tool(true, '/admin/population', 'Population', 'Populasyon', 'Everyone who lives here; add, remove, record a death', 'Lahat ng nakatira; magdagdag, mag-alis, magtala ng pumanaw', 'chart'),
        tool(records, '/admin/households', 'Families', 'Mga pamilya', 'Group residents into households', 'Ipangkat ang residente sa sambahayan', 'home'),
        tool(records, '/admin/reverify', 'Address changes', 'Paglipat ng tirahan', 'Check proof when someone moves', 'Suriin ang patunay kapag may lumipat', 'home'),
        tool(records, '/admin/purok-leaders', 'Purok leaders', 'Mga lider ng purok', 'Choose the leader of each purok', 'Pumili ng lider ng bawat purok', 'users'),
        tool(records || sup, '/admin/users', 'Online accounts', 'Mga online account', 'Find an account; stop one that is misused', 'Hanapin ang account; ihinto kung inaabuso', 'user'),
      ],
    },
    {
      key: 'requests',
      icon: 'file',
      title: t('Requests', 'Mga hiling'),
      sub: t('What residents ask the office for', 'Mga hinihiling ng residente sa opisina'),
      tools: [
        tool(manages, '/admin/requests', 'Document requests', 'Hiling na dokumento', 'Clearances and certificates people asked for', 'Clearance at sertipikong hiniling', 'file'),
        tool(true, '/admin/desk', 'Help at the hall', 'Tulong sa hall', 'Make a request for someone who walked in', 'Gumawa ng hiling para sa pumunta sa hall', 'users'),
        tool(manages, '/admin/resident-reports', 'Problems reported', 'Inireport na problema', 'Broken lights, garbage, noise and other reports', 'Sirang ilaw, basura, ingay at iba pa', 'flag'),
        tool(records, '/admin/settlements', 'Settlement schedule', 'Iskedyul ng pag-aayos', 'Hearings today, scheduled, not yet scheduled, settled', 'Pagdinig ngayon, nakaiskedyul, wala pa, naayos', 'users'),
        tool(health, '/admin/medicines', 'Medicines', 'Mga gamot', 'Health center stock and medicine requests', 'Stock ng health center at hiling na gamot', 'heart'),
        tool(health, '/admin/pets', 'Pets', 'Mga alagang hayop', 'Dogs, cats and rabies shots', 'Aso, pusa at bakuna sa rabies', 'heart'),
        tool(records, '/admin/pickup-slots', 'Pickup times', 'Oras ng pagkuha', 'Days and times people can claim papers', 'Araw at oras ng pagkuha ng papeles', 'grid'),
        tool(records, '/admin/feedback', 'Feedback', 'Puna', 'Star ratings per office and what residents said', 'Bituin ng bawat opisina at sinabi ng residente', 'heart'),
        tool(records || health || hasRole('treasurer', 'sk_admin'), '/admin/appointments', 'Appointments', 'Mga appointment', 'Open time slots and see who booked', 'Magbukas ng oras at tingnan kung sino ang nag-book', 'grid'),
        tool(records, '/admin/lost-found', 'Lost and found', 'Nawala at napulot', 'Check posts before they show to everyone', 'Suriin ang post bago makita ng lahat', 'flag'),
      ],
    },
    {
      key: 'money',
      icon: 'gift',
      title: t('Money and aid', 'Pera at tulong'),
      sub: t('Payments, funds and help programs', 'Bayarin, pondo at programang tulong'),
      tools: [
        tool(money, '/admin/funds', 'Payments and funds', 'Bayarin at pondo', 'Money in and out, shown on the public board', 'Pumasok at lumabas na pera, nasa pampublikong board', 'chart'),
        tool(manages, '/admin/distributions', 'Aid and sign-ups', 'Ayuda at pagpaparehistro', 'Relief goods, school supplies, program sign-ups', 'Relief goods, gamit pang-eskwela, pagpaparehistro', 'gift'),
        tool(records, '/admin/programs', '4Ps and aid lists', '4Ps at listahan ng tulong', 'Who gets 4Ps and other help', 'Sino ang tumatanggap ng 4Ps at iba pang tulong', 'gift'),
        tool(records || money, '/admin/overview', 'Barangay overview', 'Kabuuang tanaw', 'Population, blotter, income and requests for the year', 'Populasyon, blotter, kita at hiling sa taon', 'chart'),
        tool(records || money, '/admin/equipment', 'Equipment lending', 'Pahiram ng gamit', 'Chairs, tents, sound system, vehicle: who has them', 'Upuan, tolda, sound system, sasakyan: sino ang may hawak', 'grid'),
        tool(records || money || health, '/admin/monthly-reports', 'Reports to the town', 'Ulat sa munisipyo', 'Population, documents, blotter and health; print or Excel', 'Populasyon, dokumento, blotter at kalusugan; i-print o Excel', 'file'),
        tool(manages || money, '/admin/stats', 'Monthly summary', 'Buwanang buod', 'Numbers for your monthly report', 'Bilang para sa buwanang ulat', 'chart'),
      ],
    },
    {
      key: 'posts',
      icon: 'news',
      title: t('Posts and messages', 'Post at mensahe'),
      sub: t('Talking with the community', 'Pakikipag-usap sa komunidad'),
      tools: [
        tool(manages, '/admin/posts/new', 'Write a post', 'Sumulat ng post', 'An announcement with pictures', 'Anunsyo na may larawan', 'news'),
        tool(manages, '/admin/posts', 'All posts', 'Lahat ng post', 'Edit or remove what was posted', 'I-edit o alisin ang nai-post', 'news'),
        tool(true, '/admin/inbox', 'Messages', 'Mga mensahe', 'Answer questions residents sent', 'Sagutin ang tanong ng residente', 'inbox'),
        tool(manages, '/admin/community', 'Events and more', 'Event at iba pa', 'Events, polls, jobs, volunteers, projects', 'Event, botohan, trabaho, boluntaryo, proyekto', 'leaf'),
        tool(records, '/admin/minutes', 'Session minutes', 'Katitikan ng sesyon', 'Write minutes; the Punong Barangay approves and posts them', 'Isulat ang katitikan; aaprubahan at ipo-post ng Punong Barangay', 'file'),
        tool(manages, '/admin/officials', 'Officials list',
 'Listahan ng opisyal', 'Who works in each office', 'Sino ang nasa bawat opisina', 'users'),
        tool(true, '/admin/reports', 'Reported posts', 'Inireport na post', 'Posts or comments people said are wrong', 'Post o komentong inireport', 'flag'),
      ],
    },
    {
      key: 'safety',
      icon: 'shield',
      title: t('Safety', 'Kaligtasan'),
      sub: t('Emergencies and protection', 'Emerhensiya at proteksyon'),
      tools: [
        tool(hasRole('barangay_admin', 'tanod_admin'), '/admin/alerts', 'Emergency alert', 'Babala sa emerhensiya', 'Warn everyone about a typhoon, flood or fire', 'Babalaan ang lahat sa bagyo, baha o sunog', 'flag'),
        tool(hasRole('barangay_admin', 'tanod_admin', 'secretary'), '/admin/preparedness', 'Disaster list', 'Listahan sa sakuna', 'Seniors, PWD, pregnant and babies per purok, for evacuation', 'Senior, PWD, buntis at sanggol bawat purok, para sa paglikas', 'heart'),
        tool(!!me?.roles.includes('vawc_desk'), '/admin/protection', 'Private cases', 'Pribadong kaso', 'VAWC and child protection', 'VAWC at proteksyon ng bata', 'shield'),
      ],
    },
    {
      key: 'setup',
      icon: 'settings',
      title: t('Setup and records', 'Setup at talaan'),
      sub: t('Settings, roles and history', 'Setting, tungkulin at kasaysayan'),
      tools: [
        tool(records || money, '/admin/request-types', 'Papers and fees', 'Papeles at bayad', 'What people can ask for, and the fee', 'Ano ang puwedeng hilingin, at ang bayad', 'settings'),
        tool(sup, '/admin/accounts', 'Make accounts', 'Gumawa ng account', 'New sign-ins one by one or many at once; reset passwords', 'Bagong sign-in isa-isa o maramihan; i-reset ang password', 'user'),
        tool(sup, '/admin/team', 'Staff and roles', 'Staff at tungkulin', 'Give each office account its job', 'Bigyan ng trabaho ang bawat account', 'users'),
        tool(sup, '/admin/settings', 'Barangay details', 'Detalye ng barangay', 'Name, address and officials', 'Pangalan, tirahan at opisyal', 'settings'),
        tool(sup, '/admin/features', 'Turn parts on or off', 'Buksan o isara ang bahagi', 'Choose which parts of the website are used', 'Piliin kung aling bahagi ng website ang gagamitin', 'grid'),
        tool(sup, '/admin/audit', 'Activity history', 'Kasaysayan ng aktibidad', 'Who did what, and when', 'Sino ang gumawa ng ano, at kailan', 'file'),
        tool(hasRole('barangay_admin', 'super_admin'), '/admin/exports', 'Backups', 'Backup', 'Download a copy of the records', 'I-download ang kopya ng talaan', 'inbox'),
        tool(true, '/admin/duties', 'Who can do what', 'Sino ang gagawa ng ano', 'What each office account is allowed to do', 'Ano ang puwedeng gawin ng bawat account', 'shield'),
      ],
    },
  ];
  return groups
    .map((g) => ({ ...g, tools: g.tools.filter((x): x is OfficeTool => !!x) }))
    .filter((g) => g.tools.length > 0);
}
