import { createRouter, createWebHistory } from 'vue-router'
import LoginView from '../views/LoginView.vue'
import RegisterView from '../views/RegisterView.vue'
import PetsView from '../views/PetsView.vue'
import { session } from '../services/api'
import { authGuard } from './guard'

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

// Refresco silencioso al cargar y redirecciones según la sesión (ver guard.ts).
router.beforeEach((to) => authGuard(session, to))

// Si la sesión caduca y no se puede renovar (refresh revocado o caducado), se vuelve a /login.
session.onExpired(() => {
  const current = router.currentRoute.value
  if (current.meta.requiresAuth) {
    void router.replace({ path: '/login', query: { redirect: current.fullPath } })
  }
})

export default router
