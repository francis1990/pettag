import { createRouter, createWebHistory } from 'vue-router'
import LoginView from '../views/LoginView.vue'
import RegisterView from '../views/RegisterView.vue'
import PetsView from '../views/PetsView.vue'
import { getAccessToken } from '../services/api'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: LoginView },
    { path: '/register', component: RegisterView },
    {
      path: '/pets',
      component: PetsView,
      meta: { requiresAuth: true },
    },
    { path: '/', redirect: '/pets' },
  ],
})

router.beforeEach((to) => {
  if (to.meta.requiresAuth && !getAccessToken()) {
    return '/login'
  }
})

export default router
