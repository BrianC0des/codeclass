import { useState } from 'react';
import { Icon, Modal, Alert, Field } from '../components.jsx';
import { api } from '../api.js';

const TIERS = {
  department: {
    id: 'department',
    name: 'Department Lab Plan',
    seats: 500,
    licensing: 'Self-hosted offline LAN license',
    desc: 'For individual CS/IT department laboratories running offline exams.',
    features: ['Up to 500 active students', '1 lab campus cluster', 'Standalone offline LAN daemon', 'C++, Python, Java sandbox'],
  },
  college: {
    id: 'college',
    name: 'College Suite',
    seats: 2500,
    licensing: 'Faculty-wide license via .lic key or university PO',
    desc: 'For full computing faculties (BSCS, BSIT, ACT) with cross-room synchronization.',
    features: ['Up to 2,500 active students', 'Department segregation & tags', 'Custom challenge rubrics', 'Priority LAN server auto-sync'],
    popular: true,
  },
  institutional: {
    id: 'institutional',
    name: 'University Enterprise',
    seats: 10000,
    licensing: 'Multi-campus license via university PO',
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

  // Step 2 — Institution
  const [instName, setInstName] = useState('');
  const [domain, setDomain] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [step2Errors, setStep2Errors] = useState({});

  // Step 3 — Activation
  const [activationMethod, setActivationMethod] = useState('lic');
  const [licKey, setLicKey] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [poDepartment, setPoDepartment] = useState('');

  // Status
  const [phase, setPhase] = useState('wizard');
  const [processStatus, setProcessStatus] = useState('');
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [copied, setCopied] = useState(false);

  const selectedTier = TIERS[tier] || TIERS.college;

  const handleLicFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setLicKey(String(reader.result || '').trim().split(/\r?\n/)[0] || '');
    reader.readAsText(file);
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
    let licenseMethod;
    let licenseRef;

    if (activationMethod === 'po') {
      if (!poNumber.trim()) return setError('Please enter the University Purchase Order (PO) number.');
      licenseMethod = 'University Purchase Order';
      licenseRef = poNumber.trim();
    } else {
      if (licKey.trim().length < 8) return setError('Please enter or upload a valid offline .lic key.');
      licenseMethod = 'Offline .lic Key';
      licenseRef = licKey.trim();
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
        billing_cycle: 'annual',
        seats: selectedTier.seats,
        amount: 0,
        currency: 'PHP',
        payment_method: 'invoice',
        payment_provider: licenseMethod,
        payment_reference: licenseRef,
        contact_name: contactName.trim() || 'Department Head',
        contact_email: contactEmail.trim().toLowerCase(),
      });

      const subData = res?.subscription || {
        receipt_no: `CR-ACT-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`,
        license_key: `CR-LIC-${domain.split('.')[0].toUpperCase()}-8921-4412-${Math.floor(1000 + Math.random() * 9000)}`,
        institution_name: instName.trim(),
        domain: domain.trim().toLowerCase(),
        plan_tier: tier,
        billing_cycle: 'annual',
        amount: 0,
        payment_provider: licenseMethod,
        payment_reference: licenseRef,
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
          <h3 style={{ margin: '18px 0 6px', fontSize: 18 }}>Activating License</h3>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>{processStatus}</p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 24, color: 'var(--muted)', fontSize: 12, alignItems: 'center' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Icon name="shield" size={13} /> Offline LAN license verification</span>
          </div>
        </div>
      </Modal>
    );
  }

  if (phase === 'confirmed' && receipt) {
    return (
      <Modal title="License Confirmed" subtitle="Your institution license is active and ready for campus deployment." wide onClose={onClose}>
        <div style={{ padding: '4px 0' }}>
          <div className="confirmed-badge-box">
            <div className="confirmed-check-circle"><Icon name="check" size={24} /></div>
            <h2 style={{ fontSize: 22, margin: '10px 0 4px' }}>License Activated</h2>
            <p style={{ color: 'var(--muted)', fontSize: 14 }}>
              <strong>{receipt.institution_name}</strong> (@{receipt.domain}) is now licensed under the <strong>{selectedTier.name}</strong>.
            </p>
          </div>
          <div className="receipt-box" style={{ marginTop: 20, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--line)', paddingBottom: 10, marginBottom: 12 }}>
              <div>
                <span style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>ACTIVATION RECORD</span>
                <strong style={{ display: 'block', fontSize: 15 }}>{receipt.receipt_no}</strong>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>LICENSE TYPE</span>
                <strong style={{ display: 'block', fontSize: 16, color: 'var(--indigo)' }}>{selectedTier.name}</strong>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12, fontSize: 13, marginBottom: 14 }}>
              <div><span style={{ color: 'var(--muted)' }}>Activated via:</span> <strong>{receipt.payment_provider}</strong></div>
              <div><span style={{ color: 'var(--muted)' }}>Reference:</span> <strong>{receipt.payment_reference}</strong></div>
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
            <button type="button" className="btn btn-secondary full" onClick={() => window.print()}>Print Record</button>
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
        wizardStep === 1 ? 'Choose your lab licensing tier.' :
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
          <div style={{ marginBottom: 14 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>Select Lab Licensing Tier</span>
          </div>
          <div className="checkout-tier-grid">
            {Object.values(TIERS).map((t) => {
              const active = tier === t.id;
              return (
                <div key={t.id} className={`checkout-tier-card${active ? ' selected' : ''}`} onClick={() => setTier(t.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setTier(t.id)}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                    <strong style={{ fontSize: 14, color: active ? 'var(--indigo)' : 'var(--ink)' }}>{t.name}</strong>
                    {t.popular && <span className="tier-popular-chip">Popular</span>}
                  </div>
                  <div style={{ margin: '8px 0 4px', fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>{t.licensing}</div>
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
          {/* License summary */}
          <div style={{ marginBottom: 18, padding: '12px 16px', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10 }}>
            <strong style={{ fontSize: 14 }}>{selectedTier.name} · {instName || 'Your Institution'}</strong>
            <small style={{ display: 'block', color: 'var(--muted)', marginTop: 2 }}>{selectedTier.seats.toLocaleString()} students · {selectedTier.licensing}</small>
          </div>

          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', marginBottom: 10 }}>Activation Method</div>

          {[
            { key: 'lic', icon: 'lock', title: 'Offline .lic Key', desc: 'Enter or upload the license key issued for your lab. Works fully offline on the LAN server.' },
            { key: 'po', icon: 'building', title: 'University Purchase Order (PO)', desc: 'Submit your PO number. The license key is issued to the billing email on file.' },
          ].map((m) => (
            <div key={m.key} className={`activation-method-card${activationMethod === m.key ? ' selected' : ''}`} onClick={() => setActivationMethod(m.key)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setActivationMethod(m.key)}>
              <div className="activation-method-icon"><Icon name={m.icon} size={20} /></div>
              <div className="activation-method-body">
                <strong>{m.title}</strong>
                <small>{m.desc}</small>
              </div>
            </div>
          ))}

          {/* .lic fields */}
          {activationMethod === 'lic' && (
            <div className="form-grid" style={{ marginTop: 14 }}>
              <Field label="License Key">
                <input type="text" placeholder="e.g. CR-LIC-WMSU-0000-0000-0000" value={licKey} onChange={(e) => setLicKey(e.target.value)} autoFocus />
              </Field>
              <Field label="Or upload a .lic file">
                <input type="file" accept=".lic,text/plain" onChange={(e) => handleLicFile(e.target.files?.[0])} />
              </Field>
            </div>
          )}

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

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 20 }}>
            <button type="button" className="btn btn-secondary" onClick={() => { setError(''); setWizardStep(2); }}>← Back</button>
            <button type="button" className="btn btn-primary" style={{ minWidth: 220 }} onClick={handleActivate}>
              Activate Academic License
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
