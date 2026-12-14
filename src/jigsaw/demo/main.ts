import { createApp } from 'vue';
import { createStore } from 'vuex';
import jigsaw from '../index';
import Demo from './Demo.vue';

const store = createStore({});
createApp(Demo).use(store).use(jigsaw, { store }).mount('#app');
