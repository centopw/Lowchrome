<script setup lang="ts">
const box = cn("p-[22px]");
</script>
<template>
  <p class="lead">😀 <i class="w-[20px]">Vue</i></p>
  <p :class="cn('text-[#123]')" :style="{ padding: '21px', color: theme('colors.blue', '#bad') }">Binding</p>
</template>
<style scoped>.lead { color: oklch(40% 0.2 42); }</style>
