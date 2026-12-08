import DropZone from './components/DropZone.tsx';
import ErrorPanel from './components/ErrorPanel.tsx';
import Progress from './components/Progress.tsx';
import ResultView from './components/ResultView.tsx';
import { useAnalysis } from './components/useAnalysis.ts';

export default function App() {
  const { state, start, retry, reset } = useAnalysis();

  return (
    <main className="page">
      <h1>PDF Insight</h1>
      <p className="lead">
        Wgraj plik PDF, a otrzymasz krótkie podsumowanie i uporządkowane dane w formacie JSON.
      </p>
      {state.kind === 'idle' && <DropZone onFile={start} />}
      {state.kind === 'extracting' && (
        <Progress
          fileName={state.fileName}
          stage="extracting"
          done={state.done}
          total={state.total}
        />
      )}
      {state.kind === 'analyzing' && <Progress fileName={state.fileName} stage="analyzing" />}
      {state.kind === 'error' && (
        <ErrorPanel
          fileName={state.fileName}
          message={state.message}
          onRetry={retry}
          onReset={reset}
        />
      )}
      {state.kind === 'done' && <ResultView result={state.result} onReset={reset} />}
    </main>
  );
}
