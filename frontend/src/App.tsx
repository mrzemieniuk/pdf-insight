import ExtractionProbe from './components/ExtractionProbe.tsx';

export default function App() {
  return (
    <main className="page">
      <h1>PDF Insight</h1>
      <p>Wgraj plik PDF, a otrzymasz krótkie podsumowanie i uporządkowane dane w formacie JSON.</p>
      <p className="muted">Aplikacja jest w budowie.</p>
      <ExtractionProbe />
    </main>
  );
}
