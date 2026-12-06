<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../services/api'

const router = useRouter()
const route = useRoute()

/** Solo rutas internas ("/algo", no "//host" ni URL absolutas): evita redirecciones abiertas. */
function safeRedirect(value: unknown): string {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : '/pets'
}
const email = ref('')
const password = ref('')
const error = ref('')

async function submit() {
  error.value = ''
  try {
    await api.login(email.value, password.value)
    await router.push(safeRedirect(route.query.redirect))
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : 'Unable to sign in'
  }
}
</script>

<template>
  <main class="mx-auto max-w-md px-6 py-12">
    <h1 class="text-3xl font-semibold">Iniciar sesión</h1>
    <form class="mt-8 space-y-4" @submit.prevent="submit">
      <label class="block">
        <span class="mb-1 block text-sm font-medium">Correo electrónico</span>
        <input v-model="email" type="email" required class="w-full rounded-lg border px-3 py-2" />
      </label>
      <label class="block">
        <span class="mb-1 block text-sm font-medium">Contraseña</span>
        <input v-model="password" type="password" required class="w-full rounded-lg border px-3 py-2" />
      </label>
      <p v-if="error" class="text-sm text-red-600">{{ error }}</p>
      <button type="submit" class="w-full rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white">
        Entrar
      </button>
    </form>
  </main>
</template>
