import type { Preview } from '@storybook/react-vite';
import '../app/tokens.css';
import '../app/components.css';
import '../stories/stories.css';

const preview: Preview = {
  globalTypes: {
    theme: { description: 'Light or dark', toolbar: { title: 'Theme', items: ['light', 'dark'], dynamicTitle: true } }
  },
  initialGlobals: { theme: 'light' },
  decorators: [(Story, { globals }) => {
    document.documentElement.dataset.theme = globals.theme;
    return <div className="show"><Story /></div>;
  }]
};
export default preview;
