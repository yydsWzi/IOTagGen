import { useEffect } from 'react';
import { MainPage } from './pages/MainPage';
import { useConfigStore } from './store/configStore';
import './lib/handsontableZhCN';
import { installEventCapture } from './lib/appEvents';

function App() {
  const { loadFromLocalStorage } = useConfigStore();
  useEffect(installEventCapture, []);

  useEffect(() => {
    loadFromLocalStorage();
  }, [loadFromLocalStorage]);

  return <MainPage />;
}

export default App;
