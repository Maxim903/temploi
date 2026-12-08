export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  return (
    <div className="login">
      <form action="/api/login" method="post" className="card form">
        <h2>Connexion à la console</h2>
        <input type="hidden" name="next" value={sp.next ?? "/"} />
        <label>
          Mot de passe
          <input type="password" name="password" autoFocus required />
        </label>
        {sp.error && <p className="flash flash-err">Mot de passe incorrect</p>}
        <button className="btn btn-primary">Entrer</button>
      </form>
    </div>
  );
}
