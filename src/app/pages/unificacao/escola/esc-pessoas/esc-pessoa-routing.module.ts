import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';

import { EscPessoaComponent } from './esc-pessoa.component';
import { EscPessoaIudComponent } from './esc-pessoa-iud/esc-pessoa-iud.component';

const routes: Routes = [
  {
    path: '',
    component: EscPessoaComponent,
    children: [
      {
        path: '',
        redirectTo: 'esc-pessoa-iud',
        pathMatch: 'full',
      },
      {
        path: 'esc-pessoa-iud',
        component: EscPessoaIudComponent,
      },
    ],
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class EscPessoaRoutingModule { }

export const escPessoaRoutedComponents = [
  EscPessoaComponent,
  EscPessoaIudComponent,
];
