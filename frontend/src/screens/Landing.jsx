import { useState } from 'react';
import { Icon, Modal, Field, Alert } from '../components.jsx';
import { api } from '../api.js';
import { SubscriptionModal } from '../components/SubscriptionModal.jsx';

export function Landing({ onOpenAuth, onDemoRole }) {
  const [showSubModal, setShowSubModal] = useState(false);
  const [subModalTier, setSubModalTier] = useState('college');

  const openSubscription = (targetTier = 'college') => {
    setSubModalTier(targetTier);
    setShowSubModal(true);
  };

  return (
    <div className="landing-shell">
      {/* Top Sticky Header */}
      <header className="landing-header">
        <div className="landing-header-inner">
          <div className="landing-brand">
            <div className="brand-mark">&lt;/&gt;</div>
            <div className="landing-brand-text">
              <span className="landing-brand-title">CodeRoom</span>
              <span className="landing-brand-subtitle">CS Laboratory &amp; Assessment Engine</span>
            </div>
          </div>

          <nav className="landing-nav">
            <a href="#features">Features</a>
            <a href="#plans">School Plans</a>
          </nav>

          <div className="landing-auth-actions">
            <button
              type="button"
              className="btn btn-ghost landing-login-btn"
              onClick={() => onOpenAuth('signin')}
            >
              Sign In
            </button>
            <button
              type="button"
              className="btn btn-primary landing-signup-btn"
              onClick={() => onOpenAuth('signup')}
            >
              Create Account
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="how-it-works" className="landing-hero">
        <div className="landing-hero-grid">
          {/* Left Column: Mission, Badges & CTAs */}
          <div className="hero-copy">
            <div className="hero-badge">
              <span className="badge-pulse" />
              <span>University &amp; College CS Laboratory Platform</span>
            </div>

            <h1 className="hero-heading">
              The Hybrid Offline-First CS Laboratory &amp; Practical Exam Suite
            </h1>

            <p className="hero-subtext">
              Engineered for seamless computer science assessment in university labs. Run timed programming exams
              and algorithmic problem sets with real-time GCC/Python/JDK sandboxing, criterion rubrics, and offline LAN resilience.
            </p>

            <div className="hero-tags">
              <span className="hero-tag"><Icon name="shield" size={14} /> 100% Offline LAN Mode</span>
              <span className="hero-tag"><Icon name="code" size={14} /> C++, Java, &amp; Python 3</span>
              <span className="hero-tag"><Icon name="award" size={14} /> Custom Challenge Rubrics</span>
              <span className="hero-tag"><Icon name="building" size={14} /> @school.edu.ph Multi-Tenant</span>
            </div>

            <div className="hero-ctas">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => onOpenAuth('signin')}
              >
                Enter Lab Portal <Icon name="arrow" size={18} />
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={() => onOpenAuth('signup')}
              >
                Register Student Account
              </button>
            </div>

            {/* Quick Demo Role Launchers (dev builds only) */}
            {import.meta.env.DEV && (
            <div className="hero-demo-launchers">
              <span className="demo-label">Quick Prototype Launchers:</span>
              <div className="demo-buttons">
                <button
                  type="button"
                  className="demo-chip demo-student"
                  onClick={() => onDemoRole('student')}
                  title="Launch Student Portal"
                >
                  <Icon name="code" size={14} /> Student View
                </button>
                <button
                  type="button"
                  className="demo-chip demo-professor"
                  onClick={() => onDemoRole('professor')}
                  title="Launch Professor Workspace"
                >
                  <Icon name="book" size={14} /> Professor View
                </button>
                <button
                  type="button"
                  className="demo-chip demo-admin"
                  onClick={() => onDemoRole('admin')}
                  title="Launch Admin Control Center"
                >
                  <Icon name="shield" size={14} /> Admin View
                </button>
              </div>
            </div>
            )}
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="landing-section">
        <div className="section-header-centered">
          <p className="section-eyebrow">LAB CAPABILITIES</p>
          <h2 className="section-headline">Purpose-Built for University CS Programs</h2>
          <p className="section-subtitle">
            Reliable during full network outages, robust against plagiarism, and compliant with academic curricula.
          </p>
        </div>

        <div className="landing-features-grid">
          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="shield" size={24} /></div>
            <h3>Offline-First LAN Resilience</h3>
            <p>Operates autonomously inside air-gapped university computer laboratories. Tests execute locally with Zero Cloud Dependency during campus power or internet interruptions.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="play" size={24} /></div>
            <h3>Dry-Run &amp; Two-Tier Test Suite</h3>
            <p>Students test algorithms against visible sample test cases before submitting. Final scores evaluate against hidden automated tests and anti-hardcoding heuristics.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="award" size={24} /></div>
            <h3>Custom Rubric Grading</h3>
            <p>Each professor builds an editable rubric per challenge, combining auto-graded correctness with manual feedback on algorithm efficiency, code elegance, and edge cases.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="users" size={24} /></div>
            <h3>Bulk Roster &amp; Challenge Sync</h3>
            <p>Export gradebooks to CSV, import institutional student lists in seconds, and share challenge banks between professors via standardized JSON schema.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="clock" size={24} /></div>
            <h3>Timed Exam Anti-Tamper Engine</h3>
            <p>Monitors client tab switches, blocks external copy/paste events during practicals, and logs forensic audit timestamps directly into the professor review dashboard.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="building" size={24} /></div>
            <h3>Multi-Campus Tenant Isolation</h3>
            <p>Multi-school architecture supporting verified institutional domains (e.g. @school1.edu.ph, @school2.edu.ph) with isolated faculty workspaces and student cohorts.</p>
          </div>
        </div>
      </section>

      {/* Phase 5 Multi-Tenant School Subscription Tiers */}
      <section id="plans" className="landing-section landing-section-alt">
        <div className="section-header-centered">
          <p className="section-eyebrow">INSTITUTIONAL LICENSING</p>
          <h2 className="section-headline">Scalable Tiers for Computing Departments</h2>
          <p className="section-subtitle">
            Deploy on local department lab hardware or university-wide private cloud with domain whitelisting.
          </p>
        </div>

        <div className="pricing-grid">
          {/* Department Lab Plan */}
          <div className="pricing-card">
            <div className="pricing-header">
              <span className="pricing-tier">Department Lab Plan</span>
              <div className="pricing-cost">
                <span className="currency">₱</span>
                <span className="amount">Free</span>
                <span className="term">/ Academic Open Source</span>
              </div>
              <p className="pricing-desc">Perfect for individual CS/IT department laboratories running offline exams.</p>
            </div>
            <ul className="pricing-features">
              <li><Icon name="check" size={16} /> Up to 500 Active Enrolled Students</li>
              <li><Icon name="check" size={16} /> 1 Academic Campus / Computer Lab</li>
              <li><Icon name="check" size={16} /> Standalone Offline LAN Daemon</li>
              <li><Icon name="check" size={16} /> Standard C++, Python &amp; Java Sandbox</li>
              <li><Icon name="check" size={16} /> CSV Gradebook &amp; Roster Export</li>
              <li><Icon name="check" size={16} /> Single Institutional Domain (@school.edu.ph)</li>
            </ul>
            <button
              type="button"
              className="btn btn-secondary full"
              onClick={() => openSubscription('department')}
            >
              Get Started Free
            </button>
          </div>

          {/* College Suite */}
          <div className="pricing-card popular">
            <div className="popular-badge">Most Popular for Computing Colleges</div>
            <div className="pricing-header">
              <span className="pricing-tier">College Suite</span>
              <div className="pricing-cost">
                <span className="currency">₱</span>
                <span className="amount">4,999</span>
                <span className="term">/ mo (₱47,990 / yr)</span>
              </div>
              <p className="pricing-desc">For full computing faculties (BSCS, BSIT, ACT) with cross-room synchronization.</p>
            </div>
            <ul className="pricing-features">
              <li><Icon name="check" size={16} /> Up to 2,500 Active Students</li>
              <li><Icon name="check" size={16} /> Multi-Department Segregation &amp; Room Tags</li>
              <li><Icon name="check" size={16} /> Custom Rubric Builder &amp; Auto-Sum</li>
              <li><Icon name="check" size={16} /> Anti-Hardcoding Heuristic Warning Guard</li>
              <li><Icon name="check" size={16} /> Priority LAN Server Auto-Sync</li>
              <li><Icon name="check" size={16} /> Role-Based Access (Deans, Dept Heads, Faculty)</li>
            </ul>
            <button
              type="button"
              className="btn btn-primary full"
              onClick={() => openSubscription('college')}
            >
              Subscribe / Upgrade Plan
            </button>
          </div>

          {/* University Enterprise */}
          <div className="pricing-card">
            <div className="pricing-header">
              <span className="pricing-tier">University Enterprise</span>
              <div className="pricing-cost">
                <span className="currency">₱</span>
                <span className="amount">12,999</span>
                <span className="term">/ mo (₱124,790 / yr)</span>
              </div>
              <p className="pricing-desc">Multi-campus university deployment with central identity management &amp; SLAs.</p>
            </div>
            <ul className="pricing-features">
              <li><Icon name="check" size={16} /> Unlimited Students &amp; Faculty Accounts</li>
              <li><Icon name="check" size={16} /> Multi-Campus Tenant Provisioning</li>
              <li><Icon name="check" size={16} /> Institutional SSO &amp; LDAP / OAuth2 Ready</li>
              <li><Icon name="check" size={16} /> Isolated Dockerized Code Runner Clusters</li>
              <li><Icon name="check" size={16} /> Dedicated On-Premise Installation Support</li>
              <li><Icon name="check" size={16} /> 24/7 Practical Exam Uptime Guarantee</li>
            </ul>
            <button
              type="button"
              className="btn btn-secondary full"
              onClick={() => openSubscription('institutional')}
            >
              Subscribe Enterprise
            </button>
          </div>
        </div>

        {/* Institutional Subscription & Onboarding Workflow */}
        <div className="rubric-preview-card" style={{ marginTop: 32, padding: '32px 28px' }}>
          <div className="section-header-centered" style={{ marginBottom: 18 }}>
            <p className="section-eyebrow">ONBOARDING</p>
            <h2 className="section-headline" style={{ fontSize: 22 }}>Institutional Subscription &amp; Onboarding</h2>
            <p className="section-subtitle">
              From first request to active seats, in four steps.
            </p>
          </div>

          <div className="landing-features-grid">
            <div className="feature-card">
              <div className="feature-icon-wrap"><Icon name="file" size={22} /></div>
              <h3>1. Choose Plan &amp; Seats</h3>
              <p>Select your tier, enter school domain, and student seat requirements.</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon-wrap"><Icon name="shield" size={22} /></div>
              <h3>2. Secure Payment Gateway</h3>
              <p>Pay instantly with Visa, Mastercard, GCash, Maya, or University PO Net-30.</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon-wrap"><Icon name="building" size={22} /></div>
              <h3>3. Provision School Tenant</h3>
              <p>Automated provisioning of your isolated database schema and tenant.</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon-wrap"><Icon name="users" size={22} /></div>
              <h3>4. Offline LAN License</h3>
              <p>Instant official tax receipt &amp; offline LAN campus license activation key.</p>
            </div>
          </div>

          <div style={{ textAlign: 'center', marginTop: 22 }}>
            <button type="button" className="btn btn-primary" onClick={() => openSubscription('college')}>
              Subscribe School Plan
            </button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <div className="footer-col-brand">
            <div className="landing-brand">
              <div className="brand-mark">&lt;/&gt;</div>
              <span className="landing-brand-title">CodeRoom</span>
            </div>
            <p className="footer-text">
              University &amp; College CS Laboratory Platform<br />
              Built for computer science departments and their partner institutions.
            </p>
            <div className="footer-status-pill">
              <span className="status-live-dot" /> All Computer Lab Clusters Operational
            </div>
          </div>

          <div className="footer-links-col">
            <h4>Platform</h4>
            <a href="#features">Offline LAN Engine</a>
            <a href="#how-it-works">How It Works</a>
            <a href="#plans">Institutional Tiers</a>
          </div>

          <div className="footer-links-col">
            <h4>Academic Labs</h4>
            <span onClick={() => onDemoRole('student')}>Student IDE Portal</span>
            <span onClick={() => onDemoRole('professor')}>Professor Gradebook</span>
            <span onClick={() => onDemoRole('admin')}>Campus Administration</span>
          </div>

          <div className="footer-links-col">
            <h4>Support &amp; Security</h4>
            <span>Lab Hardware Requirements</span>
            <span>Anti-Cheating Policy</span>
            <span>Offline Sync Protocol</span>
            <span>Privacy Notice</span>
          </div>
        </div>

        <div className="footer-bottom-bar">
          <p>© 2026 CodeRoom. Built for university and college CS laboratories and their partner institutions.</p>
          <div className="footer-bottom-links">
            <button type="button" onClick={() => onOpenAuth('signin')}>Portal Login</button>
            <button type="button" onClick={() => onOpenAuth('signup')}>Student Registration</button>
          </div>
        </div>
      </footer>

      {showSubModal && (
        <SubscriptionModal
          initialTier={subModalTier}
          onClose={() => setShowSubModal(false)}
        />
      )}
    </div>
  );
}
