import { createRouter, createWebHistory } from 'vue-router'
import LoginView from '../views/LoginView.vue'
import RegisterView from '../views/RegisterView.vue'
import PetsView from '../views/PetsView.vue'
import { session } from '../services/api'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: LoginView, meta: { guestOnly: true } },
    { path: '/register', component: RegisterView, meta: { guestOnly: true } },
    {
      path: '/pets',
      component: PetsView,
      meta: { requiresAuth: true },
    },
    { path: '/', redirect: '/pets' },
  ],
})

// Al cargar la SPA no hay token en memoria: se intenta un refresco silencioso con la cookie
// (una vez por carga). Sin sesión válida, las rutas privadas llevan a /login.
router.beforeEach(async (to) => {
  const authenticated = await session.restore()
  if (to.meta.requiresAuth && !authenticated) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
  if (to.meta.guestOnly && authenticated) {
    return '/pets'
  }
})

// Si la sesión caduca y no se puede renovar (refresh revocado o caducado), se vuelve a /login.
session.onExpired(() => {
  const current = router.currentRoute.value
  if (current.meta.requiresAuth) {
    void router.replace({ path: '/login', query: { redirect: current.fullPath } })
  }
})

export default router
