import { Injectable, Injector } from '@angular/core';
import { HttpParams } from '@angular/common/http';

import { environment } from '../../../../../environments/environment';
import { BaseResourceService } from '../../../../shared/services/base-resource.service';
import { FiltroPaginado } from '../../../../shared/filters/filtro-paginado';

export class EscPessoaFilters {
  pagina = 0;
  itensPorPagina = 1000;
  totalRegistros = 0;

  pessoa: number | null = null;
  nome = '';
  cpf: string | null = null;
  dataNascimento: string | null = null;
  statusCadastro: string | null = null;

  params = new HttpParams();
}

@Injectable({ providedIn: 'root' })
export class EscPessoaService extends BaseResourceService<any> {

  private listaApiPath = environment.apiUrl + 'esc-pessoas';

  constructor(protected injector: Injector) {
    super(environment.apiUrl + 'esc-pessoas', injector, (json) => json);
  }

  pesquisar(filtro: FiltroPaginado): Promise<any> {
    const params = filtro.params || new HttpParams();

    return this.http
      .get<any>(this.listaApiPath, { params })
      .toPromise()
      .then((response) => {
        const escPessoas = Array.isArray(response) ? response : (response?.content ?? []);
        const total = Array.isArray(response) ? escPessoas.length : (response?.totalElements ?? 0);

        return { escPessoas, total };
      });
  }
}
