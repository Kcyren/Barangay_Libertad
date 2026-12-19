import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../../components/ui';
import { useLang } from '../../lib/i18n';
import { ROLE_LABELS, ROLE_LABELS_FIL, type RoleName } from '../../lib/types';

type Duty = { role: RoleName; can: [string, string][]; cannot: [string, string][] };

/** Plain list of what each office account may and may not do, so everyone knows who to ask. */
export function DutiesPage() {
  const { t, lang } = useLang();
  const { me } = useAuth();
  const mine = new Set(me?.roles ?? []);
  const duties: Duty[] = [
    {
      role: 'barangay_admin',
      can: [
        ['See every office tool and the work waiting in each', 'Makita ang lahat ng gamit ng opisina at ang naghihintay na trabaho'],
        ['Give the final yes or no on clearances, certificates and indigency papers', 'Magbigay ng huling oo o hindi sa clearance, sertipiko at indigency'],
        ['Send emergency alerts and write posts', 'Magpadala ng babala sa emerhensiya at sumulat ng post'],
        ['Look at payments and funds', 'Tingnan ang bayarin at pondo'],
      ],
      cannot: [
        ['Add or change money records (the Treasurer does this)', 'Magdagdag o magbago ng talaan ng pera (ang Ingat-yaman ang gagawa)'],
        ['Change website settings or give roles (the System Administrator does this)', 'Magbago ng setting ng website o magbigay ng tungkulin (ang Tagapamahala ng sistema ang gagawa)'],
      ],
    },
    {
      role: 'secretary',
      can: [
        ['Approve or decline new sign-ups', 'Aprubahan o tanggihan ang bagong nag-sign up'],
        ['Handle Resident IDs, population, families and address changes', 'Asikasuhin ang Resident ID, populasyon, pamilya at paglipat ng tirahan'],
        ['Check document requests and prepare them', 'Suriin at ihanda ang hiling na dokumento'],
        ['Approve simple papers that do not need the Punong Barangay', 'Aprubahan ang simpleng papeles na hindi kailangan ng Punong Barangay'],
      ],
      cannot: [
        ['Give the final yes or no on papers marked "Needs the Punong Barangay"', 'Magbigay ng huling oo o hindi sa papeles na "Kailangan ng Punong Barangay"'],
        ['Add or change money records', 'Magdagdag o magbago ng talaan ng pera'],
      ],
    },
    {
      role: 'treasurer',
      can: [
        ['Record payments, money in and money out', 'Itala ang bayad, pumasok at lumabas na pera'],
        ['Set the fee of each paper', 'Itakda ang bayad sa bawat papeles'],
        ['See the monthly money summary', 'Makita ang buwanang buod ng pera'],
      ],
      cannot: [
        ["See residents' private records", 'Makita ang pribadong talaan ng residente'],
        ['Approve requests or IDs', 'Mag-apruba ng hiling o ID'],
      ],
    },
    {
      role: 'health_admin',
      can: [
        ['Manage health center medicines and medicine requests', 'Asikasuhin ang gamot ng health center at ang hiling na gamot'],
        ['Keep pet and rabies shot records', 'Itala ang alagang hayop at bakuna sa rabies'],
        ['Post health news', 'Mag-post ng balitang pangkalusugan'],
      ],
      cannot: [["See other offices' records", 'Makita ang talaan ng ibang opisina']],
    },
    {
      role: 'sk_admin',
      can: [
        ['Post youth events and programs', 'Mag-post ng event at programa ng kabataan'],
        ['Check job posts', 'Suriin ang post ng trabaho'],
      ],
      cannot: [["See residents' private records", 'Makita ang pribadong talaan ng residente']],
    },
    {
      role: 'tanod_admin',
      can: [
        ['Send emergency alerts', 'Magpadala ng babala sa emerhensiya'],
        ['Handle peace and order reports', 'Asikasuhin ang ulat tungkol sa kapayapaan at kaayusan'],
      ],
      cannot: [['See documents, IDs or money', 'Makita ang dokumento, ID o pera']],
    },
    {
      role: 'vawc_desk',
      can: [['Handle private VAWC and child protection cases (every view is recorded)', 'Asikasuhin ang pribadong kaso ng VAWC at proteksyon ng bata (bawat pagtingin ay nakatala)']],
      cannot: [['Share case details with other offices', 'Ibahagi ang detalye ng kaso sa ibang opisina']],
    },
    {
      role: 'super_admin',
      can: [
        ['Make office accounts and give them roles', 'Gumawa ng account ng opisina at bigyan ng tungkulin'],
        ['Change barangay details and turn parts of the website on or off', 'Baguhin ang detalye ng barangay at buksan o isara ang bahagi ng website'],
        ['See the activity history and download backups', 'Makita ang kasaysayan ng aktibidad at mag-download ng backup'],
      ],
      cannot: [
        ["See residents' private records, health records or VAWC cases", 'Makita ang pribadong talaan ng residente, talaang pangkalusugan o kaso ng VAWC'],
        ['Approve requests, IDs or sign-ups', 'Mag-apruba ng hiling, ID o nag-sign up'],
      ],
    },
  ];
  const label = (r: RoleName) => (lang === 'fil' ? ROLE_LABELS_FIL : ROLE_LABELS)[r];
  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Who can do what', 'Sino ang gagawa ng ano')}
        subtitle={t(
          'Each office account has its own job. One person can have more than one. Ask the System Administrator to change a role.',
          'May sariling trabaho ang bawat account ng opisina. Puwedeng higit sa isa ang hawak ng isang tao. Sa Tagapamahala ng sistema magpapalit ng tungkulin.',
        )}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {duties.map((d) => (
          <section key={d.role} className={`card p-5 ${mine.has(d.role) ? 'ring-2 ring-[#d9b25f]' : ''}`}>
            <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold">
              {label(d.role)}
              {mine.has(d.role) && <span className="rounded-full bg-[#faf4e6] px-2 py-0.5 text-xs font-semibold text-[#7a5b1e]">{t('You', 'Ikaw')}</span>}
            </h2>
            <p className="mt-3 text-xs font-bold uppercase tracking-wide text-ok">{t('Can', 'Puwede')}</p>
            <ul className="mt-1 space-y-1 text-sm">
              {d.can.map(([en, fil]) => <li key={en} className="flex gap-2"><span aria-hidden className="text-ok">✓</span>{t(en, fil)}</li>)}
            </ul>
            <p className="mt-3 text-xs font-bold uppercase tracking-wide text-danger">{t('Cannot', 'Hindi puwede')}</p>
            <ul className="mt-1 space-y-1 text-sm text-muted">
              {d.cannot.map(([en, fil]) => <li key={en} className="flex gap-2"><span aria-hidden className="text-danger">✕</span>{t(en, fil)}</li>)}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
