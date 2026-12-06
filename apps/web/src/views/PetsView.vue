<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, session, type Pet } from '../services/api'

const router = useRouter()
const userEmail = session.currentUser?.email ?? ''

const pets = ref<Pet[]>([])
const name = ref('')
const species = ref('dog')
const error = ref('')

async function load() {
  try {
    pets.value = await api.listPets()
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : 'Unable to load pets'
  }
}

async function createPet() {
  error.value = ''
  try {
    await api.createPet({ name: name.value, species: species.value, sex: 'UNKNOWN' })
    name.value = ''
    await load()
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : 'Unable to create pet'
  }
}

async function logout() {
  await api.logout()
  await router.replace('/login')
}

onMounted(load)
</script>

<template>
  <!-- min-w-0: #app es un flex en columna; sin él, main no encoge por debajo del correo entero. -->
  <main class="mx-auto w-full min-w-0 max-w-4xl px-6 py-10">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-3xl font-semibold">Mis mascotas</h1>
      <!-- QA N-07: un correo largo sin espacios no debe desbordar a 375 px (se corta con elipsis). -->
      <div class="flex min-w-0 max-w-full items-center gap-3 text-sm">
        <span v-if="userEmail" class="min-w-0 truncate text-gray-600" :title="userEmail">{{ userEmail }}</span>
        <button type="button" class="shrink-0 rounded-lg border px-3 py-1.5 font-medium" @click="logout">
          Cerrar sesión
        </button>
      </div>
    </header>

    <form class="mt-8 flex flex-wrap gap-3" @submit.prevent="createPet">
      <input v-model="name" required placeholder="Nombre" class="rounded-lg border px-3 py-2" />
      <input v-model="species" required placeholder="Especie" class="rounded-lg border px-3 py-2" />
      <button type="submit" class="rounded-lg bg-indigo-600 px-4 py-2 text-white">Agregar</button>
    </form>

    <p v-if="error" class="mt-4 text-sm text-red-600">{{ error }}</p>

    <div class="mt-8 grid gap-4 sm:grid-cols-2">
      <article v-for="pet in pets" :key="pet.id" class="rounded-xl border p-5">
        <h2 class="text-xl font-semibold">{{ pet.name }}</h2>
        <p class="mt-1 text-gray-600">{{ pet.species }}</p>
      </article>
    </div>
  </main>
</template>
