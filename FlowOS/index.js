import { registerRootComponent } from 'expo';

import { installDevLogCapture } from './src/services/dev/devLogBuffer';
import App from './App';

installDevLogCapture();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
