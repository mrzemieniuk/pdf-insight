import DropZone from './components/DropZone.tsx';
import ErrorPanel from './components/ErrorPanel.tsx';
import HistoryList from './components/HistoryList.tsx';
import Progress from './components/Progress.tsx';
import ResultView from './components/ResultView.tsx';
import { useAnalysis } from './components/useAnalysis.ts';
import { useHistory } from './components/useHistory.ts';

export default function App() {
  const history = useHistory();
  const { state, start, open, retry, reset } = useAnalysis({ onDone: history.add });

  return (
    <main className="page">
      <h1>PDF Insight</h1>
      <p className="lead">
        Wgraj plik PDF, a otrzymasz krótkie podsumowanie i uporządkowane dane w formacie JSON.
      </p>
      {state.kind === 'idle' && (
        <>
          <DropZone onFile={start} />
          <HistoryList
            entries={history.entries}
            onOpen={open}
            onRemove={history.remove}
            onClear={history.clear}
          />
        </>
      )}
      {state.kind === 'extracting' && (
        <Progress
          fileName={state.fileName}
          stage="extracting"
          done={state.done}
          total={state.total}
          ocr={state.ocr}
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
      {state.kind === 'done' && (
        <>
          {state.notSaved && (
            <p role="status" className="notice">
              Nie udało się zapisać tej analizy w historii (pamięć przeglądarki jest niedostępna lub
              pełna). Wynik możesz nadal pobrać.
            </p>
          )}
          <ResultView result={state.result} onReset={reset} />
        </>
      )}
    </main>
  );
}
