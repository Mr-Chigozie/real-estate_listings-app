import { Link } from 'react-router-dom';
import { useSettings } from '../settings.jsx';

// Terms of Use and Privacy Policy.
// DRAFT TEXT: written to match how the app actually handles data, but it must be reviewed by a
// Nigerian lawyer (NDPA 2023 / NDPC GAID 2025) before commercial launch. Update LAST_UPDATED
// whenever either page changes.
const LAST_UPDATED = '30 November 2026';

function Contact() {
  const { site } = useSettings();
  return (
    <>
      {site.supportEmail ? <a href={`mailto:${site.supportEmail}`}>{site.supportEmail}</a> : 'our support team'}
      {site.supportPhone && <> or <a href={`tel:${site.supportPhone}`}>{site.supportPhone}</a></>}
    </>
  );
}

export function Terms() {
  const { site } = useSettings();
  const name = site.name;
  return (
    <div className="narrow legal">
      <h1>Terms of Use</h1>
      <p className="muted">Last updated: {LAST_UPDATED}</p>

      <div className="card pad">
        <p>
          These terms apply to everyone who uses {name}: people looking for property ("seekers") and landlords and
          agents who advertise it ("advertisers"). By creating an account or using the site you agree to them. Please
          also read our <Link to="/privacy">Privacy Policy</Link>.
        </p>

        <h2>1. What {name} is</h2>
        <p>
          {name} is a marketplace that connects seekers with landlords and agents. We are not a party to any tenancy,
          sale or shortlet agreement, we do not collect rent or purchase money, and we are not an estate agent for any
          listing. Any agreement you make is between you and the other person.
        </p>

        <h2>2. Accounts</h2>
        <ul>
          <li>You must be at least 18 and give accurate details, including a working email and phone number.</li>
          <li>Keep your password private. You are responsible for activity on your account.</li>
          <li>One person or business per account. Do not impersonate anyone.</li>
        </ul>

        <h2>3. Verification badges</h2>
        <p>
          An <strong>ID verified</strong> badge means our team reviewed a government ID for that advertiser.
          An <strong>Authority verified</strong> badge means we reviewed a document (such as a title document, landlord
          mandate or agency agreement) showing they may advertise that specific property. If the property's location
          is changed, the authority badge is removed until new proof is checked.
        </p>
        <p>
          Badges reduce risk but are not a guarantee. We review documents in good faith and cannot confirm every
          detail with government registries. Always inspect a property and confirm who you are dealing with before
          paying anything.
        </p>

        <h2>4. Rules for advertisers</h2>
        <ul>
          <li>Only list property that exists, is available, and that you have the right to advertise.</li>
          <li>
            Show the full cost. Rent or price, agency fee, legal fee, caution deposit, service charge and any other
            charge must be entered in the listing. Do not ask for fees that are not listed.
          </li>
          <li>Use your own, current photos. Do not post the same property more than once.</li>
          <li>Confirm availability when asked. Listings that are not confirmed are hidden from search.</li>
          <li>Never ask for "inspection fees" or any payment before an inspection.</li>
        </ul>

        <h2>5. Rules for everyone</h2>
        <ul>
          <li>No fraud, scams, harassment, discrimination, spam or misleading content.</li>
          <li>Reviews must be honest and about a real inspection or deal.</li>
          <li>Do not use contact details from the site for anything other than the listing you asked about.</li>
          <li>Do not scrape the site, overload it, or try to get around its security or limits.</li>
        </ul>

        <h2>6. Reports and moderation</h2>
        <p>
          You can report a listing or advertiser. When several people report the same listing it may be hidden
          automatically while our team reviews it. We may edit, hide or remove content, and suspend or close accounts,
          that break these terms or put users at risk. Where we can, we will tell you why.
        </p>

        <h2>7. Paid services</h2>
        <p>
          Browsing and contacting advertisers is free. Advertisers can pay for featured listings and subscription
          plans. Prices and durations are shown before you pay, and payments are processed by Paystack. Paid
          services start immediately, so fees are not refundable except where the law requires it or a payment was
          taken in error. If we remove a listing for breaking these terms, any featured time on it is lost.
        </p>

        <h2>8. Liability</h2>
        <p>
          The site is provided "as is". To the extent the law allows, {name} is not liable for losses arising from
          dealings between users, from listing content written by advertisers, or from service interruptions. Nothing
          in these terms limits rights you have under Nigerian consumer protection law.
        </p>

        <h2>9. Changes and governing law</h2>
        <p>
          We may update these terms; the date above shows the latest version. If a change is significant we will tell
          you by email or on the site. These terms are governed by the laws of the Federal Republic of Nigeria.
        </p>

        <h2>10. Contact</h2>
        <p>Questions or complaints: <Contact />.</p>
      </div>
    </div>
  );
}

export function Privacy() {
  const { site } = useSettings();
  const name = site.name;
  return (
    <div className="narrow legal">
      <h1>Privacy Policy</h1>
      <p className="muted">Last updated: {LAST_UPDATED}</p>

      <div className="card pad">
        <p>
          This policy explains what personal data {name} collects, why, who can see it, and your rights under the
          Nigeria Data Protection Act 2023 (NDPA). {name} is the data controller for the data described here.
        </p>

        <h2>1. What we collect</h2>
        <ul>
          <li><strong>Account details:</strong> name, email, phone number, account type, business name (optional), and your password (stored only as a secure hash).</li>
          <li><strong>Identity documents</strong> (advertisers): the government ID you upload for verification.</li>
          <li><strong>Authority documents</strong> (advertisers): title documents, mandates or agency agreements for a listing.</li>
          <li><strong>Listings:</strong> property details, address, prices, fees and photos.</li>
          <li><strong>Activity:</strong> messages, inspection requests, recorded deals, reviews and reports, including any evidence you upload.</li>
          <li><strong>Preferences:</strong> your answers to the welcome questionnaire and any listing alerts you turn on.</li>
          <li><strong>Payments:</strong> the plan or feature bought, amount, date and Paystack reference. Card details go directly to Paystack; we never see or store them.</li>
          <li><strong>Technical data:</strong> IP address and request logs, used for security and abuse prevention.</li>
        </ul>

        <h2>2. Why we use it (and our legal basis)</h2>
        <ul>
          <li>Running your account and the marketplace, and sending service emails (performance of our contract with you).</li>
          <li>Verifying advertisers, preventing fraud, and investigating reports (our legitimate interest in a safe marketplace, and your consent when you upload documents).</li>
          <li>Listing alerts and onboarding suggestions (your consent, which you can withdraw at any time).</li>
          <li>Payment records and responding to lawful requests (legal obligations).</li>
        </ul>
        <p>We do not sell your personal data, and we do not use it for third-party advertising.</p>

        <h2>3. Who can see what</h2>
        <ul>
          <li><strong>Public:</strong> listings (without the exact street address), advertiser names, badges, reviews and replies.</li>
          <li><strong>Signed-in users:</strong> an advertiser's phone number.</li>
          <li><strong>A seeker with a confirmed inspection:</strong> the exact street address of that property.</li>
          <li><strong>The other person in a conversation:</strong> your messages.</li>
          <li><strong>{name} administrators only:</strong> ID documents, authority documents and report evidence. These are kept in private storage and are never published.</li>
        </ul>

        <h2>4. Service providers</h2>
        <p>
          We share data only as needed with providers that run the service for us: website and database hosting,
          email delivery, and Paystack for payments. Some may store data outside Nigeria; where they do, we rely on the
          safeguards the NDPA requires for cross-border transfers.
        </p>

        <h2>5. How long we keep it</h2>
        <p>
          We keep account data while your account is open. After an account is closed we delete or anonymise it,
          except records we must keep for fraud prevention, disputes, or legal and tax reasons (such as payment
          records and upheld reports), which are kept only as long as needed for those purposes.
        </p>

        <h2>6. Security</h2>
        <p>
          Passwords are hashed, sensitive documents are kept in private storage that only administrators can open,
          administrator actions are logged, and sign-in and messaging are rate-limited to stop abuse. No system is
          perfectly secure; if a breach affects your data we will notify you and the Nigeria Data Protection
          Commission as the law requires.
        </p>

        <h2>7. Your rights</h2>
        <p>Under the NDPA you can ask us to:</p>
        <ul>
          <li>give you a copy of your personal data;</li>
          <li>correct data that is wrong;</li>
          <li>delete your data or close your account;</li>
          <li>restrict or object to how we use it, or withdraw consent;</li>
          <li>send your data to you or another provider in a usable format.</li>
        </ul>
        <p>
          Contact <Contact /> to make a request. We will respond within the time the law requires. You can also
          complain to the Nigeria Data Protection Commission (NDPC).
        </p>

        <h2>8. Browser storage</h2>
        <p>
          We use your browser's local storage to keep you signed in, save your welcome-questionnaire progress, and remember announcements you have dismissed.
          We do not use advertising or tracking cookies.
        </p>

        <h2>9. Children</h2>
        <p>{name} is for adults. We do not knowingly collect data from anyone under 18.</p>

        <h2>10. Changes</h2>
        <p>
          We will post any changes here and update the date above. If a change is significant we will tell you by
          email or on the site.
        </p>
      </div>
    </div>
  );
}
