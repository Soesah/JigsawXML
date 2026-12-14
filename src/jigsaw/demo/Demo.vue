<script setup lang="ts">
import { ref } from 'vue';

const savedXml = ref('');
</script>

<template>
  <main>
    <h1>Jigsaw recipe test</h1>
    <p>
      Edit the sample recipe below. Save shows the serialized XML; it does not
      write to the server, and reloading resets the recipe.
    </p>
    <jigsaw
      xml="/jigsaw-demo-recipe.xml"
      stylesheet="/recipe.xsl"
      schema="/recipe.xsd"
      config="/config.json"
      @save="savedXml = $event"
    />
    <section v-if="savedXml">
      <label for="saved-xml">Saved XML</label>
      <textarea id="saved-xml" :value="savedXml" readonly rows="14" spellcheck="false" />
    </section>
  </main>
</template>

<style scoped>
main {
  max-width: 1000px;
  margin: 2rem auto;
  padding: 0 1rem;
  color: #24292f;
  font: 16px/1.5 system-ui, sans-serif;
}
section { margin-top: 1.5rem; }
label { display: block; font-weight: 600; margin-bottom: 0.5rem; }
textarea { box-sizing: border-box; width: 100%; padding: 0.75rem; font: 14px/1.5 monospace; }
</style>

<style lang="less">
.jigsaw-content {
  @import '../../css/less/box.less';
  @import '../../css/less/recipe.less';

  .notes {
    background: #c36f4d;
    color: #eddad2;
    border-radius: 4px;
    padding: 0.2em 1.5em;
  }

  @media (max-width: 768px) {
    .recipe .summary { float: none; width: auto; margin: 1em 0; }
    .recipe .summary-text { padding-right: 0; }
  }
}
</style>
