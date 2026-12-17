import { Link } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useLang } from '../../lib/i18n';
import { Alert, PageHeader } from '../../components/ui';
import { FeesList } from '../funds/FundsPages';

export function ServicesPage() {
  const { session, me, bootstrap } = useAuth();
  const { t } = useLang();
  const verified = me?.profile?.status === 'verified';
  const hotlines = bootstrap?.settings.hotlines ?? [];
  const tiles = [
    { to: '/services/request', title: t('Request a document', 'Humiling ng dokumento'), text: t('Barangay clearance, certificates, permits and other services.', 'Barangay clearance, sertipiko, permit at iba pa.') },
    { to: '/services/resident-id', title: t('Barangay Resident ID', 'Barangay Resident ID'), text: t('Apply online with your photo. Your National ID or Voter\'s ID can fill in the form.', 'Mag-apply online gamit ang litrato. Puwedeng punan ng National ID o Voter\'s ID ang form.') },
    { to: '/requests', title: t('My requests', 'Aking mga hiling'), text: t('Track status, see what to bring, and show your claim stub.', 'Tingnan ang status, ano ang dadalhin, at ang claim stub.') },
    { to: '/reports/new', title: t('Report a problem', 'Mag-report ng problema'), text: t('Broken streetlight, garbage, noise, peace and order, blotter, suggestions.', 'Sirang ilaw, basura, ingay, kapayapaan, blotter, mungkahi.') },
    { to: '/reports', title: t('My reports', 'Aking mga report'), text: t('Follow what the barangay did about your reports.', 'Alamin ang ginawa ng barangay sa iyong report.') },
    { to: '/programs', title: t('Programs and distributions', 'Mga programa at ayuda'), text: t('Register for programs you qualify for and get your claim code.', 'Magparehistro sa mga programang pasok ka at kunin ang claim code.') },
    { to: '/contact', title: t('Message an official', 'Mag-message sa opisyal'), text: t('Ask the barangay a question. Not for emergencies.', 'Magtanong sa barangay. Hindi para sa emergency.') },
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Services', 'Mga Serbisyo')}
        subtitle={t('Do it online, then visit the hall only when you need to pick something up.', 'Gawin online, at pumunta lang sa hall kapag may kukunin na.')}
      />
      {!session && (
        <Alert title={t('You can look around without an account', 'Puwede kang tumingin kahit walang account')}>
          {t('Items marked "Verified residents" need a verified account. ', 'Ang may markang "Verified residents" ay nangangailangan ng verified na account. ')}
          <Link to="/signup" className="font-semibold underline">{t('Create an account', 'Gumawa ng account')}</Link>
        </Alert>
      )}
      {session && !verified && <Alert tone="warn">{t('These open once your account is verified.', 'Bubukas ang mga ito kapag na-verify na ang iyong account.')}</Alert>}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((tile) => (
          <li key={tile.to}>
            <Link to={tile.to} className="card block h-full hover:bg-brand-soft">
              <div className="flex items-start justify-between gap-2">
                <p className="text-lg font-semibold">{tile.title}</p>
                {!verified && (
                  <span className="shrink-0 rounded-full bg-canvas px-2 py-0.5 text-[0.7rem] font-semibold text-muted" title={t('Needs a verified account', 'Kailangan ng verified na account')}>
                    🔒 {t('Verified residents', 'Verified residents')}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-muted">{tile.text}</p>
            </Link>
          </li>
        ))}
        <li>
          <Link to="/help" className="card block h-full border-danger/40 hover:bg-danger-soft">
            <p className="text-lg font-semibold text-danger">{t('Get help now', 'Humingi ng tulong ngayon')}</p>
            <p className="mt-1 text-sm text-muted">{t('Confidential help for violence at home. Only the assigned desk sees it.', 'Kumpidensyal na tulong para sa karahasan sa tahanan. Ang nakatalagang desk lang ang makakakita.')}</p>
          </Link>
        </li>
      </ul>

      <section id="fees" className="card scroll-mt-28">
        <h2 className="mb-1 text-lg font-semibold">{t('Fees: what needs payment and what is free', 'Bayarin: ano ang may bayad at ano ang libre')}</h2>
        <p className="mb-3 text-sm text-muted">{t('Tap a document to start a request.', 'I-tap ang dokumento para magsimula ng hiling.')}</p>
        <FeesList linkToRequest />
      </section>

      {hotlines.length > 0 && (
        <section className="card">
          <h2 className="text-lg font-semibold">{t('Emergency hotlines', 'Mga emergency hotline')}</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {hotlines.map((h) => (
              <li key={h.name + h.number}>
                <a className="flex min-h-11 items-center justify-between rounded-lg border border-line px-3 hover:bg-brand-soft" href={`tel:${h.number.replace(/[^0-9+]/g, '')}`}>
                  <span>{h.name}</span>
                  <span className="font-bold">{h.number}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
