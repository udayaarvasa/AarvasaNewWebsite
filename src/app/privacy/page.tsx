import { Metadata } from "next";
import { PageHero } from "@/components/lux/page-hero";

export const metadata: Metadata = {
  title: "Privacy Policy | Aarvasa",
  alternates: { canonical: "/privacy" },
  description: "Privacy Policy for Aarvasa Innovations Pvt. Ltd.",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="pb-24">
      <PageHero eyebrow="Effective Date: 01/07/2025 · Last updated: December 2026" title="Privacy Policy" size="compact" />
      <div className="mx-auto mt-4 max-w-4xl rounded-[28px] border border-rule bg-paper-raised/60 px-6 py-12 sm:px-12">

        <div className="prose prose-lg max-w-none text-ink-muted">
          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              1. Introduction
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <p>
                Aarvasa Innovations Private Limited (&quot;Aarvasa&quot;, &quot;we&quot;, &quot;us&quot;, or &quot;our&quot;) is committed to protecting your privacy when using our website, apps, APIs, or services (&quot;Services&quot;). By using our Services, you consent to this Privacy Policy. If you disagree, do not use our Services. This policy works alongside our Terms of Service.
              </p>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              2. Data Collection: Categories and Methods
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <div>
                <strong className="text-ink">A. User-Provided Data:</strong>
                <ul className="list-disc pl-5 mt-2 space-y-1">
                  <li><strong>Account Info:</strong> Name, DOB, Aadhaar/PAN, address, phone, email, job info.</li>
                  <li><strong>Transactions:</strong> None through the website. Online payments are not currently available, so we do not collect UPI, card or bank details here.</li>
                  <li><strong>Support:</strong> Emails, chats, feedback, survey responses.</li>
                  <li><strong>Enquiries:</strong> The name, email, phone number and message you send about a property or project.</li>
                  <li><strong>AI advisor:</strong> The questions you type into the advisor. We do not store advisor conversations in our database.</li>
                  <li><strong>App messages:</strong> Messages you send to developers in the Aarvasa app.</li>
                </ul>
              </div>
              <div>
                <strong className="text-ink">B. Automatically Collected Data:</strong> Your IP address, browser and device details reach our servers when you load a page, and we use them to deliver the page and to limit abuse. We also record the product events described in section 2D. We do not use Google Analytics or any other third-party analytics or advertising service.
              </div>
              <div>
                <strong className="text-ink">C. Third-Party Sources:</strong> Google, if you choose &quot;Continue with Google&quot;: your name, email address and profile picture. Credit info (e.g., CIBIL) with consent.
              </div>
              <div id="analytics">
                <strong className="text-ink">D. Product Analytics, Cookies and Your Choices:</strong>
                <ul className="list-disc pl-5 mt-2 space-y-1">
                  <li><strong>What we record:</strong> Our own servers record named events such as a project page being viewed, a 3D view or guided tour being opened, a search filter being applied, an enquiry being sent or a developer chat being started. An event holds the event name, the time, which project, city or property type it concerns, and a few counts or steps (for example, which filter was used, never what you typed).</li>
                  <li><strong>Who it is linked to:</strong> If you are signed in, an event is linked to your account. Otherwise it is anonymous. We do not store your IP address, a device identifier or a cookie identifier with an event. Events from Aarvasa&apos;s own test accounts are excluded from the figures we report.</li>
                  <li><strong>Why:</strong> To understand which projects and features people use and to improve them. Events are not used for advertising and are not shared with or sold to anyone.</li>
                  <li><strong>Your choice:</strong> If your browser sends a Global Privacy Control or Do Not Track signal, our website does not send these events. In the Aarvasa app, starting a new chat with a developer is recorded by our server when the chat is created; the record holds only the event, the project and your account, never the message.</li>
                  <li><strong>Cookies and local storage:</strong> We use only the cookies needed to sign you in and keep your session secure. Your property comparison list is kept in your browser&apos;s local storage and is not sent to us. We do not use advertising or third-party analytics cookies.</li>
                </ul>
              </div>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              3. Purpose of Data Processing
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <ul className="list-disc pl-5 space-y-2">
                <li><strong>Contractual:</strong> Account, transactions, support.</li>
                <li><strong>Legal:</strong> Fraud, tax (Form 26AS), court orders.</li>
                <li><strong>Legitimate Interest:</strong> Optimization, marketing (opt-out available).</li>
                <li><strong>Product analytics:</strong> Measuring how our Services are used, with the first-party events described in section 2D (opt-out available).</li>
                <li><strong>Consent:</strong> Newsletters, third-party sharing.</li>
              </ul>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              4. Disclosures and Data Sharing
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <ul className="list-disc pl-5 space-y-2">
                <li><strong>Service Providers:</strong>
                  <ul className="list-disc pl-5 mt-2 space-y-1">
                    <li>Amazon Web Services (United States, us-east-1 region): hosting, our database and delivery of images, films and 3D models.</li>
                    <li>Google: sign-in, if you choose &quot;Continue with Google&quot;; maps on project pages, which your browser loads directly from Google; and the AI advisor, whose questions are processed by Google&apos;s Gemini service to produce answers.</li>
                    <li>Cloudinary: storage of images that signed-in users upload.</li>
                    <li>No payment provider is used, as online payments are not currently available.</li>
                  </ul>
                </li>
                <li><strong>Regulators:</strong> SEBI, RBI, law enforcement.</li>
                <li><strong>Business Transfers:</strong> In mergers/acquisitions with notice.</li>
              </ul>
              <p className="font-semibold text-gold-ink">We never sell your data for advertising purposes.</p>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              5. User Rights and Controls
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <ul className="list-disc pl-5 space-y-2">
                <li><strong>Access:</strong> Export data from Dashboard in CSV/PDF.</li>
                <li><strong>Rectify/Delete:</strong> Fix errors unless retention is required.</li>
                <li><strong>Marketing:</strong> Unsubscribe from emails or use Google Ads Settings.</li>
                <li><strong>Analytics:</strong> Turn on Global Privacy Control or Do Not Track in your browser (see section 2D).</li>
              </ul>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              6. Security Measures
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <ul className="list-disc pl-5 space-y-2">
                <li>AES-256 encryption for stored data and backups; TLS (1.3 supported) for data in transit.</li>
                <li>Role-based access: administrative functions are limited to administrator accounts.</li>
                <li>See our <a href="/security" className="underline">Security Policy</a> for what is in place and what is still in progress.</li>
              </ul>
              <p className="mt-4 bg-white/5 p-4 rounded-xl border border-rule">
                <strong className="text-gold-ink">User Tips:</strong> Use a strong, unique password or sign in with Google, and sign out on shared devices. Never share passwords insecurely.
              </p>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              7. Data Retention Schedule
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <ul className="list-disc pl-5 space-y-2">
                <li><strong>KYC:</strong> 10 years post-closure</li>
                <li><strong>Transaction History:</strong> 7 years (as per IT Act)</li>
                <li><strong>Marketing Preferences:</strong> Until user opts out</li>
                <li><strong>Product analytics events:</strong> We have not yet set an automatic deletion period. If an account is deleted, its events are kept without any link to that account.</li>
              </ul>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              8. International Transfers
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <p>
                Our Services are hosted by Amazon Web Services in the United States. The providers listed in section 4 may process data in other countries.
              </p>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              9. Policy Changes
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <p>
                We notify users of major changes 30 days in advance via email and app banners.
              </p>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              10. Grievance Redressal
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <p><strong>Data Protection Officer (DPO):</strong></p>
              <div className="bg-white/5 p-6 rounded-2xl border border-rule">
                <p>Mailing Address: Aarvasa Innovations Pvt. Ltd., 3 Flr, off Windsar Sq Opp,Vishal Megamart Kolar Rd, Kolar Road,Huzur, Bhopal- 462042, Madhya Pradesh.</p>
                <p>Noida, UP – 201301</p>
              </div>
            </div>
          </section>

          <section className="mb-10">
            <h2 className="heading-serif text-2xl text-ink mb-4 border-b border-rule pb-2">
              11. Jurisdiction-Specific Disclosures
            </h2>
            <div className="space-y-4 text-sm sm:text-base leading-relaxed">
              <div>
                <strong className="text-ink">California (CCPA):</strong>
                <ul className="list-disc pl-5 mt-2 space-y-1">
                  <li>Opt out of data &quot;sales&quot; (we don&apos;t sell).</li>
                  <li>Submit requests via privacy.aarvasa.com/ccpa</li>
                </ul>
              </div>
              <div className="mt-4">
                <strong className="text-ink">EU (GDPR):</strong> Refer to Section 3 for Legal Basis. Right to file complaints with authorities.
              </div>
            </div>
          </section>

          <div className="mt-16 p-8 bg-claret text-white rounded-3xl text-center shadow-luxury-xl">
            <p className="text-sm mb-4">
              This version replaces all previous editions.
            </p>
            <p className="text-ink-muted text-sm">
              © 2024 Aarvasa Technologies Pvt. Ltd. All rights reserved. &quot;Aarvasa&quot; and the lotus symbol are trademarks.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
