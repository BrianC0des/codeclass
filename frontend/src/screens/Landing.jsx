import { Icon } from '../components.jsx';

export function Landing({ onOpenAuth }) {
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
          </nav>

          <div className="landing-auth-actions">
            <button
              type="button"
              className="btn btn-ghost landing-login-btn"
              onClick={() => onOpenAuth('signin')}
            >
              Sign In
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
              A practical coding classroom for your campus lab
            </h1>

            <p className="hero-subtext">
              Run programming classes and practical assessments over your campus LAN. Students write, run, and submit C++, Python, and Java in a browser while professors manage challenges, automated tests, and rubric-based grading.
            </p>

            <div className="hero-tags">
              <span className="hero-tag"><Icon name="shield" size={14} /> Local campus LAN</span>
              <span className="hero-tag"><Icon name="code" size={14} /> C++, Java &amp; Python</span>
              <span className="hero-tag"><Icon name="award" size={14} /> Automated tests + rubrics</span>
              <span className="hero-tag"><Icon name="building" size={14} /> CSV roster tools</span>
            </div>

            <div className="hero-ctas">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => onOpenAuth('signin')}
              >
                Enter Lab Portal <Icon name="arrow" size={18} />
              </button>
              <p className="muted">Student accounts are provided by your professor.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="landing-section">
        <div className="section-header-centered">
          <p className="section-eyebrow">LAB CAPABILITIES</p>
          <h2 className="section-headline">Purpose-Built for University CS Programs</h2>
          <p className="section-subtitle">
            A focused workspace for programming exercises, classroom management, and practical assessment.
          </p>
        </div>

        <div className="landing-features-grid">
          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="shield" size={24} /></div>
            <h3>Local LAN deployment</h3>
            <p>Run CodeRoom on a lab computer and let students connect over the local network. Core classroom work stays on the campus LAN.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="play" size={24} /></div>
            <h3>Automated test cases</h3>
            <p>Students can run sample tests before submitting. Final submissions are evaluated against the test cases configured by their professor.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="award" size={24} /></div>
            <h3>Rubric-based grading</h3>
            <p>Professors combine automated test results with manual rubric scores and written feedback for each challenge.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="users" size={24} /></div>
            <h3>CSV roster management</h3>
            <p>Import student rosters from CSV and export class rosters and grade data. Challenge definitions can also be exported and imported as JSON.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="clock" size={24} /></div>
            <h3>Practical assessment tools</h3>
            <p>Use timed challenges and activity signals such as tab switches and focus changes to help professors review practical sessions.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon-wrap"><Icon name="building" size={24} /></div>
            <h3>Academic class structure</h3>
            <p>Administrators manage programs, academic terms, and sections. Professors own their classrooms and manage their enrolled students.</p>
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
              University programming classroom platform<br />
              Built for university programming classes and practical assessments.
            </p>
            <div className="footer-status-pill">
              <span className="status-live-dot" /> Designed for campus LAN labs
            </div>
          </div>

          <div className="footer-links-col">
            <h4>Platform</h4>
            <a href="#features">Offline LAN Engine</a>
            <a href="#how-it-works">How It Works</a>
            <a href="#features">Classroom tools</a>
          </div>

          <div className="footer-links-col">
            <h4>Academic Labs</h4>
            <a href="#features">Student coding workspace</a>
            <a href="#features">Professor classroom tools</a>
            <a href="#features">Academic administration</a>
          </div>

          <div className="footer-links-col">
            <h4>Deployment &amp; Access</h4>
            <span>Local campus LAN</span>
            <span>Role-based classroom access</span>
            <span>Professor-owned classrooms</span>
            <span>CSV roster tools</span>
          </div>
        </div>

        <div className="footer-bottom-bar">
          <p>© 2026 CodeRoom. Built for university programming classes and practical assessments.</p>
          <div className="footer-bottom-links">
            <button type="button" onClick={() => onOpenAuth('signin')}>Portal Login</button>
            <span>Student accounts are provided by professors</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
