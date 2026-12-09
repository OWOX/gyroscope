import { createRoot } from 'react-dom/client';
import { connect } from '@owox/plugin-sdk';
import { App } from './App';
import { HostLoadingContext } from './ui/LoadingBar';
import { followTheme } from './theme';
import './styles.css';

const root = createRoot(document.getElementById('root')!);

connect().then(
  (ctx) => {
    followTheme(ctx);
    root.render(<HostLoadingContext value={ctx.ui.startLoading}><App ctx={ctx} /></HostLoadingContext>);
  },
  () => {
    root.render(<p style={{ padding: 24 }}>Open Gyroscope from Plugins in OWOX Data Marts.</p>);
  },
);
