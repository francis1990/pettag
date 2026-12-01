<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, setAccessToken } from '../services/api'

const router = useRouter()
const email = ref('')
const password = ref('')
const error = ref('')

async function submit() {
  error.value = ''
  try {
    const result = await api.register(email.value, password.value)
    setAccessToken(result.accessToken)
    await router.push('/pets')
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : 'Unable to create account'
  }
}
</script>

<template>
  <main class="mx-auto max-w-md px-6 py-12">
    <h1 class="text-3xl font-semibold">Crear cuenta</h1>
    <form class="mt-8 space-y-4" @submit.prevent="submit">
      <label class="block">
        <span class="mb-1 block text-sm font-medium">Correo electrónico</span>
        <input v-model="email" type="email" required class="w-full rounded-lg border px-3 py-2" />
      </label>
      <label class="block">
        <span class="mb-1 block text-sm font-medium">Contraseña</span>
        <input v-model="password" type="password" minlength="12" required class="w-full rounded-lg border px-3 py-2" />
      </label>
      <p v-if="error" class="text-sm text-red-600">{{ error }}</p>
      <button type="submit" class="w-full rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white">Registrarse</button>
    </form>
  </main>
</template>
