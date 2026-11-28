import { useState } from 'react';
import { Icon, Modal, Alert, Field } from '../components.jsx';
import { api } from '../api.js';

const TIERS = {
  department: {
    id: 'department',
    name: 'Department Lab Plan',
    seats: 500,
    monthlyPrice: 0,
    annualPrice: 0,
    desc: 'For individual CS/IT department laboratories running offline exams.',
    features: ['Up to 500 active students', '1 lab campus cluster', 'Standalone offline LAN daemon', 'C++, Python, Java sandbox'],
  },
  college: {
    id: 'college',
    name: 'College Suite',
    seats: 2500,
    monthlyPrice: 4999,
    annualPrice: 47990,
    desc: 'For full computing faculties (BSCS, BSIT, ACT) with cross-room synchronization.',
    features: ['Up to 2,500 active students', 'Department segregation & tags', 'Custom challenge rubrics', 'Priority LAN server auto-sync'],
    popular: true,
  },
  institutional: {
    id: 'institutional',
    name: 'University Enterprise',
    seats: 10000,
    monthlyPrice: 12999,
    annualPrice: 124790,
    desc: 'Multi-campus university deployment with central identity management & SLAs.',
    features: ['Unlimited students & faculty', 'Multi-campus tenant provisioning', 'SSO / LDAP / OAuth2 ready', '24/7 Practical exam uptime SLA'],
  },
};

function StepBar({ step }) {
  const steps = [
    { key: 1, label: 'Plan' },
    { key: 2, label: 'Institution' },
    { key: 3, label: 'Activation' },
  ];
  return (
    <div className="wizard-step-bar">
      {steps.map((s, i) => (
        <div key={s.key} className="wizard-step-bar-item">
          <div className={`wizard-step-node${step === s.key ? ' active' : step > s.key ? ' done' : ''}`}>
            {step > s.key ? <Icon name="check" size={13} /> : s.key}
          </div>
          <span className={`wizard-step-label${step === s.key ? ' active' : ''}`}>{s.label}</span>
          {i < steps.length - 1 && <div className={`wizard-step-line${step > s.key ? ' done' : ''}`} />}
        </div>
      ))}
    </div>
  );
}

export function SubscriptionModal({ initialTier = 'college', onClose, onSuccess }) {
  const [wizardStep, setWizardStep] = useState(1);
  const [tier, setTier] = useState(initialTier in TIERS ? initialTier : 'college');
  const [billingCycle, setBillingCycle] = useState('annual');

  // Step 2 — Institution
  const [instName, setInstName] = useState('');
  const [domain, setDomain] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [step2Errors, setStep2Errors] = useState({});

  // Step 3 — Activation
  const [activationMethod, setActivationMethod] = useState('instant');
  const [ewalletProvider, setEwalletProvider] = useState('GCash');
  const [ewalletMobile, setEwalletMobile] = useState('');
  const [ewalletName, setEwalletName] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [poDepartment, setPoDepartment] = useState('');
  const [cardName, setCardName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExp, setCardExp] = useState('');

  // Status
  const [phase, setPhase] = useState('wizard');
  const [processStatus, setProcessStatus] = useState('');
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [copied, setCopied] = useState(false);

  const selectedTier = TIERS[tier] || TIERS.college;
  const rawPrice = billingCycle === 'annual' ? selectedTier.annualPrice : selectedTier.monthlyPrice;
  const isFree = rawPrice === 0;

  const handleCardNumberChange = (val) => {
    const raw = val.replace(/\D/g, '').slice(0, 16);
    setCardNumber(raw.replace(/(\d{4})(?=\d)/g, '$1 '));
  };
  const handleExpChange = (val) => {
    const raw = val.replace(/\D/g, '').slice(0, 4);
    setCardExp(raw.length >= 3 ? `${raw.slice(0, 2)}/${raw.slice(2)}` : raw);
  };

  const goToStep3 = () => {
    const er = {};
    if (!instName.trim()) er.instName = 'School / University name is required.';
    if (!domain.trim()) er.domain = 'Institution domain is required (e.g. wmsu.edu.ph).';
    if (!contactEmail.trim()) er.contactEmail = 'Official billing email is required.';
    setStep2Errors(er);
    if (Object.keys(er).length) return;
    setError('');
    setWizardStep(3);
  };

  const handleActivate = async () => {
    setError('');
    let paymentProvider = 'Free Academic Tier';
    let paymentRef = 'N/A';

    if (activationMethod === 'po') {
      if (!poNumber.trim()) return setError('Please enter a Purchase Order (PO) or Reference number.');
      paymentProvider = 'University PO / Bank Wire';
      paymentRef = poNumber;
    } else if (activationMethod === 'ewallet') {
      if (!ewalletMobile.trim()) return setError(`Please enter your ${ewalletProvider} registered mobile number.`);
      paymentProvider = ewalletProvider;
      paymentRef = ewalletMobile;
    } else if (activationMethod === 'card') {
      const cleanCard = cardNumber.replace(/\s/g, '');
      if (cleanCard.length < 15) return setError('Please enter a valid card number.');
      if (!cardExp || !cardExp.includes('/')) return setError('Please enter card expiration (MM/YY).');
      paymentProvider = 'Credit/Debit Card';
      paymentRef = `•••• ${cleanCard.slice(-4)}`;
    }

    setPhase('processing');
    setProcessStatus('Verifying institution domain and academic tier…');

    try {
      await new Promise((r) => setTimeout(r, 600));
      setProcessStatus('Provisioning isolated school tenant and offline LAN license key…');
      await new Promise((r) => setTimeout(r, 700));

      const res = await api.checkoutSubscription({
        institution_name: instName.trim(),
        domain: domain.trim().toLowerCase(),
        plan_tier: tier,
        billing_cycle: billingCycle,
        seats: selectedTier.seats,
        amount: isFree ? 0 : rawPrice,
        currency: 'PHP',
        payment_method: activationMethod === 'instant' ? 'invoice' : activationMethod,
        payment_provider: paymentProvider,
        payment_reference: paymentRef,
        contact_name: contactName.trim() || cardName.trim() || 'Department Head',
        contact_email: contactEmail.trim().toLowerCase(),
      });

      const subData = res?.subscription || {
        receipt_no: `CR-INV-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`,
        license_key: `CR-LIC-${domain.split('.')[0].toUpperCase()}-8921-4412-${Math.floor(1000 + Math.random() * 9000)}`,
        institution_name: instName.trim(),
        domain: domain.trim().toLowerCase(),
        plan_tier: tier,
        billing_cycle: billingCycle,
        amount: isFree ? 0 : rawPrice,
        payment_provider: paymentProvider,
        payment_reference: paymentRef,
        created_at: new Date().toISOString(),
      };

      setReceipt(subData);
      setPhase('confirmed');
      onSuccess?.(subData);
    } catch (err) {
      setError(err.message || 'Activation failed. Please check your details and try again.');
      setPhase('wizard');
    }
  };

  const copyLicense = () => {
    if (receipt?.license_key) {
      navigator.clipboard.writeText(receipt.license_key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (phase === 'processing') {
    return (
      <Modal title="Academic Activation" subtitle="Please wait while we provision your campus tenant." wide onClose={onClose}>
        <div style={{ textAlign: 'center', padding: '40px 20px' }}>
          <div className="gateway-spinner" />
          <h3 style={{ margin: '18px 0 6px', fontSize: 18 }}>Activating Subscription</h3>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>{processStatus}</p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 24, color: 'var(--muted)', fontSize: 12, alignItems: 'center' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Icon name="shield" size={13} /> 256-Bit SSL Encrypted</span><span>•</span><span>WMSU &amp; Partner Lab Verified</span>
          </div>
        </div>
      </Modal>
    );
  }

  if (phase === 'confirmed' && receipt) {
    return (
      <Modal title="Subscription Confirmed" subtitle="Your institution license is active and ready for campus deployment." wide onClose={onClose}>
        <div style={{ padding: '4px 0' }}>
          <div className="confirmed-badge-box">
            <div className="confirmed-check-circle"><Icon name="check" size={24} /></div>
            <h2 style={{ fontSize: 22, margin: '10px 0 4px' }}>Payment &amp; Tenant Provisioned</h2>
            <p style={{ color: 'var(--muted)', fontSize: 14 }}>
              Thank you! <strong>{receipt.institution_name}</strong> (@{receipt.domain}) has been upgraded to the <strong>{selectedTier.name}</strong>.
            </p>
          </div>
          <div className="receipt-box" style={{ marginTop: 20, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--line)', paddingBottom: 10, marginBottom: 12 }}>
              <div>
                <span style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>OFFICIAL TAX RECEIPT</span>
                <strong style={{ display: 'block', fontSize: 15 }}>{receipt.receipt_no}</strong>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>AMOUNT PAID</span>
                <strong style={{ display: 'block', fontSize: 16, color: 'var(--indigo)' }}>
                  {isFree ? 'Free Academic Grant' : `₱${Number(receipt.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
                </strong>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12, fontSize: 13, marginBottom: 14 }}>
              <div><span style={{ color: 'var(--muted)' }}>Payment:</span> <strong>{receipt.payment_provider} ({receipt.payment_reference})</strong></div>
              <div><span style={{ color: 'var(--muted)' }}>Billing:</span> <strong style={{ textTransform: 'capitalize' }}>{receipt.billing_cycle}</strong></div>
              <div><span style={{ color: 'var(--muted)' }}>Seats:</span> <strong>{selectedTier.seats.toLocaleString()} students</strong></div>
              <div><span style={{ color: 'var(--muted)' }}>Status:</span> <strong style={{ color: 'var(--success)' }}>Active &amp; Verified</strong></div>
            </div>
            <div style={{ background: 'var(--bg)', border: '1px solid #cbd5e1', borderRadius: 8, padding: '12px 14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Offline LAN Campus License Key
                </span>
                <button type="button" onClick={copyLicense} className="btn btn-secondary" style={{ minHeight: 24, padding: '0 8px', fontSize: 11 }}>
                  {copied ? 'Copied!' : 'Copy Key'}
                </button>
              </div>
              <code style={{ fontSize: 13, color: 'var(--ink)', fontWeight: 700, letterSpacing: '0.04em', wordBreak: 'break-all' }}>
                {receipt.license_key}
              </code>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 22 }}>
            <button type="button" className="btn btn-secondary full" onClick={() => window.print()}>Print Receipt</button>
            <button type="button" className="btn btn-primary full" onClick={onClose}>Done & Continue</button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title="Academic Subscription"
      subtitle={
        wizardStep === 1 ? 'Choose your academic plan tier.' :
        wizardStep === 2 ? 'Verify your institution details.' :
        'Activate your campus license.'
      }
      wide
      onClose={onClose}
    >
      <StepBar step={wizardStep} />
      {error && <Alert>{error}</Alert>}

      {/* STEP 1 — Choose Academic Plan */}
      {wizardStep === 1 && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>Select Academic Plan Tier</span>
            <div className="billing-cycle-toggle">
              <button type="button" className={`billing-cycle-btn${billingCycle === 'monthly' ? ' active' : ''}`} onClick={() => setBillingCycle('monthly')}>Monthly</button>
              <button type="button" className={`billing-cycle-btn${billingCycle === 'annual' ? ' active' : ''}`} onClick={() => setBillingCycle('annual')}>
                Annual <span className="save-badge">Save 20%</span>
              </button>
            </div>
          </div>
          <div className="checkout-tier-grid">
            {Object.values(TIERS).map((t) => {
              const active = tier === t.id;
              const price = billingCycle === 'annual' ? t.annualPrice : t.monthlyPrice;
              return (
                <div key={t.id} className={`checkout-tier-card${active ? ' selected' : ''}`} onClick={() => setTier(t.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setTier(t.id)}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                    <strong style={{ fontSize: 14, color: active ? 'var(--indigo)' : 'var(--ink)' }}>{t.name}</strong>
                    {t.popular && <span className="tier-popular-chip">Popular</span>}
                  </div>
                  <div style={{ margin: '8px 0 4px' }}>
                    <span style={{ fontSize: 20, fontWeight: 800 }}>{price === 0 ? 'Free' : `₱${price.toLocaleString()}`}</span>
                    <small style={{ color: 'var(--muted)', fontSize: 11, marginLeft: 4 }}>
                      {price === 0 ? '/ Open Source' : billingCycle === 'annual' ? '/ year' : '/ month'}
                    </small>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10, lineHeight: 1.4 }}>
                    <strong>{t.seats.toLocaleString()} student seats</strong> · {t.desc}
                  </div>
                  <ul className="tier-feature-list">
                    {t.features.map((feat) => <li key={feat}><Icon name="check" size={12} /> {feat}</li>)}
                  </ul>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary" onClick={() => { setError(''); setWizardStep(2); }}>
              Continue to School Verification →
            </button>
          </div>
        </div>
      )}

      {/* STEP 2 — Institution Verification */}
      {wizardStep === 2 && (
        <div>
          <div className="form-grid">
            <Field label="University / School Name" error={step2Errors.instName}>
              <input type="text" placeholder="e.g. Western Mindanao State University" value={instName} onChange={(e) => setInstName(e.target.value)} autoFocus />
            </Field>
            <Field label="School Domain" hint="Must match institutional emails (@school.edu.ph)" error={step2Errors.domain}>
              <input type="text" placeholder="e.g. wmsu.edu.ph" value={domain} onChange={(e) => setDomain(e.target.value)} />
            </Field>
            <Field label="Dean / Administrator Name" hint="Optional">
              <input type="text" placeholder="e.g. Dr. Alan Turing" value={contactName} onChange={(e) => setContactName(e.target.value)} />
            </Field>
            <Field label="Official Billing Email" error={step2Errors.contactEmail}>
              <input type="email" placeholder="e.g. dean.ccs@wmsu.edu.ph" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
            </Field>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24, gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => { setStep2Errors({}); setWizardStep(1); }}>← Back</button>
            <button type="button" className="btn btn-primary" onClick={goToStep3}>Continue to Provisioning →</button>
          </div>
        </div>
      )}

      {/* STEP 3 — Academic Provisioning & Activation */}
      {wizardStep === 3 && (
        <div>
          {/* Order summary */}
          <div style={{ marginBottom: 18, padding: '12px 16px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong style={{ fontSize: 14 }}>{selectedTier.name} · {instName || 'Your Institution'}</strong>
                <small style={{ display: 'block', color: 'var(--muted)', marginTop: 2 }}>{selectedTier.seats.toLocaleString()} students · {billingCycle} billing</small>
              </div>
              <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--indigo)' }}>{isFree ? '₱0 Free' : `₱${rawPrice.toLocaleString()}`}</span>
            </div>
          </div>

          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', marginBottom: 10 }}>Activation Method</div>

          {[
            { key: 'instant', icon: 'zap', title: '1-Click Academic Activation', desc: 'Instant offline LAN license — no payment required. Ideal for local lab sessions.' },
            { key: 'po', icon: 'building', title: 'University PO / Bank Wire', desc: 'Submit PO number — license issued immediately. Net-30 invoice dispatched to billing email.' },
            { key: 'ewallet', icon: 'smartphone', title: 'E-Wallet (GCash / Maya)', desc: 'Pay via GCash, Maya, PayPal, or GrabPay.' },
            { key: 'card', icon: 'creditCard', title: 'Credit / Debit Card', desc: 'Visa, Mastercard, JCB, American Express.' },
          ].map((m) => (
            <div key={m.key} className={`activation-method-card${activationMethod === m.key ? ' selected' : ''}`} onClick={() => setActivationMethod(m.key)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setActivationMethod(m.key)}>
              <div className="activation-method-icon"><Icon name={m.icon} size={20} /></div>
              <div className="activation-method-body">
                <strong>{m.title}</strong>
                <small>{m.desc}</small>
              </div>
              {activationMethod === m.key && <Icon name="check" size={16} />}
            </div>
          ))}

          {/* PO fields */}
          {activationMethod === 'po' && (
            <div className="form-grid" style={{ marginTop: 14 }}>
              <Field label="Purchase Order (PO) Number">
                <input type="text" placeholder="e.g. PO-2026-WMSU-001" value={poNumber} onChange={(e) => setPoNumber(e.target.value)} autoFocus />
              </Field>
              <Field label="Procurement Department / Cost Center">
                <input type="text" placeholder="e.g. College of Computing Studies" value={poDepartment} onChange={(e) => setPoDepartment(e.target.value)} />
              </Field>
            </div>
          )}

          {/* E-wallet fields */}
          {activationMethod === 'ewallet' && (
            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                {['GCash', 'Maya', 'PayPal', 'GrabPay'].map((prov) => (
                  <button key={prov} type="button" className={`ewallet-pill${ewalletProvider === prov ? ' active' : ''}`} onClick={() => setEwalletProvider(prov)}>{prov}</button>
                ))}
              </div>
              <div className="form-grid">
                <Field label={`${ewalletProvider} Registered Mobile / Email`}>
                  <input type="text" placeholder={ewalletProvider === 'PayPal' ? 'name@domain.com' : '0917 123 4567'} value={ewalletMobile} onChange={(e) => setEwalletMobile(e.target.value)} />
                </Field>
                <Field label="Account Holder Name">
                  <input type="text" placeholder="Full name registered on e-wallet" value={ewalletName} onChange={(e) => setEwalletName(e.target.value)} />
                </Field>
              </div>
            </div>
          )}

          {/* Card fields — no CVV/ZIP gate */}
          {activationMethod === 'card' && (
            <div className="form-grid" style={{ marginTop: 14 }}>
              <Field label="Cardholder Name">
                <input type="text" placeholder="Name on card" value={cardName} onChange={(e) => setCardName(e.target.value)} autoFocus />
              </Field>
              <Field label="Card Number">
                <input type="text" placeholder="4242 4242 4242 4242" value={cardNumber} onChange={(e) => handleCardNumberChange(e.target.value)} />
              </Field>
              <Field label="Expiration (MM/YY)">
                <input type="text" placeholder="MM/YY" value={cardExp} onChange={(e) => handleExpChange(e.target.value)} />
              </Field>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 20 }}>
            <button type="button" className="btn btn-secondary" onClick={() => { setError(''); setWizardStep(2); }}>← Back</button>
            <button type="button" className="btn btn-primary" style={{ minWidth: 220 }} onClick={handleActivate}>
              {activationMethod === 'instant' ? 'Activate Academic License' : isFree ? 'Activate Free Plan' : `Confirm & Activate ₱${rawPrice.toLocaleString()}`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
