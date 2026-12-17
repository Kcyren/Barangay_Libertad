import { useAuth } from '../context/AuthContext';
import { PageHeader } from '../components/ui';

export function PrivacyPage() {
  const { bootstrap } = useAuth();
  const s = bootstrap?.settings;
  const name = s?.barangay_name ?? 'The barangay';
  return (
    <article className="card mx-auto max-w-3xl space-y-4">
      <PageHeader title="Privacy notice" subtitle={s ? `Version ${s.privacy_notice_version}` : undefined} />
      <p>
        {name} collects your personal information to confirm that you live in the barangay and to give you access to
        announcements, chats and barangay services. We follow the Data Privacy Act of 2012 (Republic Act 10173).
      </p>
      <h2 className="text-lg font-semibold">What we collect</h2>
      <ul className="list-disc space-y-1 pl-6">
        <li>Your full name, birthdate, sex, purok and home address</li>
        <li>Your email and, if you give it, your phone number</li>
        <li>A photo of a valid ID or proof of residency, for verification only</li>
        <li>For residents under 18, the name of a parent or guardian who agrees</li>
      </ul>
      <h2 className="text-lg font-semibold">How we use and protect it</h2>
      <ul className="list-disc space-y-1 pl-6">
        <li>Only the Barangay Admin sees your ID photo. It is deleted once your account is reviewed.</li>
        <li>Other residents never see your address, phone number or birthdate.</li>
        <li>The ages and birthdates of minors are never shown.</li>
        <li>Important actions, such as approvals and role changes, are recorded in an audit log.</li>
      </ul>
      <h2 className="text-lg font-semibold">Your rights</h2>
      <p>
        You may view your details under Settings, ask the barangay office to correct them, or ask to delete your account. If
        a data breach happens, the barangay will notify the National Privacy Commission and the affected residents within 72
        hours of finding out.
      </p>
      {s?.office_hotline && <p>Questions: call the barangay hall at {s.office_hotline}.</p>}
    </article>
  );
}

export function RulesPage() {
  return (
    <article className="card mx-auto max-w-3xl space-y-4">
      <PageHeader title="Community rules" />
      <ol className="list-decimal space-y-2 pl-6">
        <li>Be respectful. No insults, threats, harassment or hate speech.</li>
        <li>Do not post anyone's personal information, such as addresses, phone numbers or photos, without consent.</li>
        <li>Share only true information. Do not spread rumors or fake news, especially during emergencies.</li>
        <li>No selling, scams, political campaigning or spam in barangay chats.</li>
        <li>For emergencies, call the hotline. Chats and reports are not watched 24 hours a day.</li>
        <li>Moderators may remove messages, mute or ban members, and suspend accounts that break these rules.</li>
      </ol>
    </article>
  );
}
