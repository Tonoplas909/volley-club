import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    // Le chunk `three` (bibliothèque 3D) mesure environ 545 ko minifié : seuil relevé à 600 ko.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // Bibliothèque 3D isolée dans son propre fichier (option non dépréciée de Vite 8 / Rolldown).
        codeSplitting: {
          groups: [
            {
              name: 'three',
              test: /[\\/]node_modules[\\/]three[\\/]/,
            },
          ],
        },
      },
    },
  },
});
