export function Landing({ onOpenAuth }) {
  return (
    <div className="landing">
      <header>
        <span className="brand"><i>&lt;/&gt;</i><span>CodeRoom</span></span>
        <div className="row">
          <button type="button" className="btn btn-ghost" onClick={() => onOpenAuth('signin')}>Sign in</button>
          <button type="button" className="btn btn-secondary" onClick={() => onOpenAuth('signup')}>Create account</button>
        </div>
      </header>
      <main>
        <div className="landing-main">
          <div>
            <h1>Programming classes that run in your own lab</h1>
            <p>Write, run and submit C++, Python and Java in the browser. CodeRoom lives on a computer in the lab, so class continues when the internet does not.</p>
            <div className="row wrap">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => onOpenAuth('signin')}>Sign in</button>
              <button type="button" className="btn btn-secondary btn-lg" onClick={() => onOpenAuth('signup')}>Create a student account</button>
            </div>
          </div>
          <figure aria-label="Example: a Python program and what happens when it runs">
            <div>{'name = input("Name: ")\ngrades = [int(g) for g in input("Grades: ").split()]\nprint(f"{name}: {sum(grades) / len(grades):.1f}")'}</div>
            <div>{'Name: '}<u>Amina</u>{'\nGrades: '}<u>88 92 79</u>{'\nAmina: 86.3\n'}<s>Program ended with exit code 0.</s></div>
          </figure>
        </div>
        <section className="landing-facts" aria-label="What CodeRoom does">
          <dl>
            <div><dt>Run it like a real program</dt><dd>Type input while the program is running, or check it against the sample cases and your own.</dd></div>
            <div><dt>Know how you are graded</dt><dd>Every challenge shows its rubric first. Tests score correctness; your professor scores the rest.</dd></div>
            <div><dt>Join with a class code</dt><dd>Sign up with your school email, enter the code from your professor, and the work is there.</dd></div>
          </dl>
        </section>
      </main>
    </div>
  );
}
