<script lang="ts">
  const cls = cn("m-[23px]");
</script>
<p class={cn("base", count > 2 && "m-[24px]",
    { "m-[25px]": false })} style:color={'#123'}>Dynamic</p>
<p class={"m-[26px]"}>😀 <span class="m-[27px]">Svelte</span></p>
<style>
  p { color: rgb(3 4 5); }
</style>
